import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, type McpServer } from "@modelcontextprotocol/server";
import type { Browser } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CanvasClient } from "../src/canvas/client.js";
import { CanvasService } from "../src/canvas/service.js";
import { LocalLearningService, type ResourceFetcher } from "../src/learning/local.js";
import { browserAttempts, BrowserUnavailableError, LazyBrowserManager, launchPreferredBrowser, parseBrowserPreference, type LtiResource } from "../src/learning/lti.js";
import { createCampusNestMcpServer } from "../src/mcp/server.js";
import { MaterialStore } from "../src/storage/store.js";

const fixture = join(import.meta.dirname, "fixtures", "slides-3p.pdf");

function resource(overrides: Partial<LtiResource> = {}): LtiResource {
  return {
    resourceLocator: "course-resource:678",
    location: "course_resource",
    resourceId: "678",
    moduleId: null,
    moduleItemId: null,
    moduleName: null,
    title: "note05",
    fileName: "note05.pdf",
    contentType: "application/pdf",
    position: 5,
    modulePosition: null,
    published: true,
    pdfAvailable: true,
    raw: { resource_id: 678, title: "note05", created_user_id: 9 },
    ...overrides,
  };
}
const moduleResource = resource({
  resourceLocator: "module-item:901",
  location: "module_item",
  resourceId: null,
  moduleId: "50",
  moduleItemId: "901",
  moduleName: "10주차",
  title: "note06",
  fileName: null,
  raw: { id: 901 },
});

function fakeFetcher(pdf: Buffer, failing = new Set<string>()) {
  const resources = [resource(), moduleResource];
  const fetcher = {
    listResources: vi.fn<ResourceFetcher["listResources"]>().mockResolvedValue(resources),
    downloadPdf: vi.fn<ResourceFetcher["downloadPdf"]>().mockImplementation(async (_courseId, locator) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (failing.has(locator)) throw new Error("LTI timeout");
      const found = resources.find((item) => item.resourceLocator === locator);
      if (!found) throw new Error("not found");
      return { resource: found, bytes: pdf, headers: { "content-type": "application/pdf", "set-cookie": "secret" } };
    }),
  };
  return fetcher;
}

let dataDir: string;
let pdf: Buffer;
let now: Date;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "ch-local-"));
  pdf = await readFile(fixture);
  now = new Date("2026-11-29T05:00:00.000Z");
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function service(fetcher: ResourceFetcher, options: { maxSyncDownloads?: number } = {}) {
  return new LocalLearningService(new MaterialStore(dataDir, () => now), fetcher, { now: () => now, ...options });
}

describe("LocalLearningService", () => {
  it("최근 목록이 있으면 LMS에 다시 묻지 않고, 시간이 지나거나 refresh면 다시 받는다", async () => {
    const fetcher = fakeFetcher(pdf);
    const learning = service(fetcher);

    const first = await learning.listResources("12345");
    await learning.listResources("12345");
    expect(fetcher.listResources).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({ untrustedContent: true, materials: [{ status: "not_downloaded" }, { status: "not_downloaded" }] });
    expect(JSON.stringify(first)).not.toContain("created_user_id");

    now = new Date(now.getTime() + 31 * 60_000);
    await learning.listResources("12345");
    await learning.listResources("12345", true);
    expect(fetcher.listResources).toHaveBeenCalledTimes(3);
    expect(fetcher.listResources).toHaveBeenNthCalledWith(2, "12345", { recheck: false });
    expect(fetcher.listResources).toHaveBeenNthCalledWith(3, "12345", { recheck: true });
  });

  it("처음 읽을 때만 PDF를 받고 이후에는 로컬에서 읽는다", async () => {
    const fetcher = fakeFetcher(pdf);
    const learning = service(fetcher);

    const first = await learning.readPages("12345", "course-resource:678", 1, 3);
    const second = await learning.readPages("12345", "course-resource:678", 2);
    await learning.pageImage("12345", "course-resource:678", 2, 96);

    expect(fetcher.downloadPdf).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({ title: "note05", pageCount: 3, nextPage: null });
    expect(first["note"]).toContain("2, 3쪽");
    expect(second).toMatchObject({ pages: [{ page: 2, kind: "visual" }, { page: 3, kind: "empty" }] });
  });

  it("강의자료실 파일이 새로 올라오면 다음에 읽을 때 다시 받고, 못 받으면 예전 자료를 보여 준다", async () => {
    const withContent = (contentId: number) => resource({ raw: { resource_id: 678, commons_content: { content_id: contentId } } });
    const fetcher = fakeFetcher(pdf);
    let current = withContent(111);
    fetcher.listResources.mockImplementation(() => Promise.resolve([current]));
    fetcher.downloadPdf.mockImplementation(() => Promise.resolve({ resource: current, bytes: pdf, headers: { etag: "\"a\"" } }));
    const learning = service(fetcher);

    await learning.listResources("12345");
    await learning.readPages("12345", "course-resource:678", 1);
    expect(fetcher.downloadPdf).toHaveBeenCalledTimes(1);

    current = withContent(222);
    const listed = await learning.listResources("12345", true);
    expect(listed).toMatchObject({ materials: [{ status: "stale" }] });

    fetcher.downloadPdf.mockRejectedValueOnce(new Error("LTI timeout"));
    const fallback = await learning.readPages("12345", "course-resource:678", 1);
    expect(fallback["note"]).toContain("예전에 받아 둔 자료");

    // 실패 직후에는 다시 받느라 기다리지 않고 예전 자료를 바로 보여 준다.
    const again = await learning.readPages("12345", "course-resource:678", 1);
    expect(again["note"]).toContain("예전에 받아 둔 자료");
    expect(fetcher.downloadPdf).toHaveBeenCalledTimes(2);

    now = new Date(now.getTime() + 11 * 60_000);
    await learning.readPages("12345", "course-resource:678", 1);
    expect(fetcher.downloadPdf).toHaveBeenCalledTimes(3);
    const after = await learning.listResources("12345");
    expect(after).toMatchObject({ materials: [{ status: "cached" }] });
    await learning.readPages("12345", "course-resource:678", 1);
    expect(fetcher.downloadPdf).toHaveBeenCalledTimes(3);
  });

  it("같은 자료를 동시에 요청해도 한 번만 받는다", async () => {
    const fetcher = fakeFetcher(pdf);
    const learning = service(fetcher);

    await Promise.all([
      learning.readPages("12345", "course-resource:678", 1),
      learning.pageImage("12345", "course-resource:678", 1, 96),
      learning.readPages("12345", "course-resource:678", 3),
    ]);
    expect(fetcher.downloadPdf).toHaveBeenCalledTimes(1);
  });

  it("과목 동기화는 받지 않은 자료만 받고 실패한 자료를 알려준다", async () => {
    const fetcher = fakeFetcher(pdf, new Set(["module-item:901"]));
    const learning = service(fetcher);
    await learning.readPages("12345", "course-resource:678", 1);

    const result = await learning.syncCourse("12345");

    expect(result).toEqual({
      courseId: "12345",
      downloaded: [],
      alreadyCached: 1,
      failed: [{ resourceLocator: "module-item:901", title: "note06" }],
      remaining: 0,
    });
    const listed = await learning.listResources("12345");
    expect(listed["materials"]).toMatchObject([{ status: "cached" }, { status: "error" }]);
  });

  it("동기화 한 번에 받는 개수를 제한하고 남은 개수를 알려준다", async () => {
    const fetcher = fakeFetcher(pdf);
    const result = await service(fetcher, { maxSyncDownloads: 1 }).syncCourse("12345");

    expect(result.downloaded).toEqual(["course-resource:678"]);
    expect(result.remaining).toBe(1);
  });

  it("받아 둔 자료만 검색하고 받지 않은 자료 수를 알려준다", async () => {
    const learning = service(fakeFetcher(pdf));
    await learning.listResources("12345");
    await learning.readPages("12345", "course-resource:678", 1);

    const result = await learning.search("라이프타임", ["12345"]);

    expect(result["hits"]).toMatchObject([{ resourceLocator: "course-resource:678", page: 1 }]);
    expect(result["note"]).toContain("1개는 검색되지 않았습니다");
  });
});

describe("로컬 모드 MCP 도구", () => {
  let server: McpServer | undefined;
  let client: Client | undefined;

  afterEach(async () => {
    await client?.close();
    await server?.close();
  });

  it("로컬 도구를 등록하고 페이지 읽기·이미지·검색을 호출한다", async () => {
    const canvas = new CanvasService(new CanvasClient({
      baseUrl: "https://learning.example.edu",
      accessToken: "test-token",
      timeoutMs: 1_000,
      fetchImpl: vi.fn<typeof fetch>(),
    }), 2);
    server = createCampusNestMcpServer(canvas, service(fakeFetcher(pdf)));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: "college-helper-test", version: "0.1.0" });
    await client.connect(clientTransport);

    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining([
      "list_course_learning_resources",
      "get_learning_resource_pages",
      "get_learning_resource_page_image",
      "search_learning_resources",
      "sync_course_learning_resources",
    ]));
    expect(names).not.toContain("get_learning_resource_text");

    const pages = await client.callTool({
      name: "get_learning_resource_pages",
      arguments: { courseId: "12345", resourceLocator: "course-resource:678", fromPage: 1, toPage: 1 },
    });
    expect(pages.isError).not.toBe(true);
    expect(pages.structuredContent).toMatchObject({ pages: [{ page: 1, kind: "text" }], nextPage: 2 });

    const image = await client.callTool({
      name: "get_learning_resource_page_image",
      arguments: { courseId: "12345", resourceLocator: "course-resource:678", page: 2, dpi: 96 },
    });
    expect(image.isError).not.toBe(true);
    expect(image.content).toMatchObject([{ type: "image", mimeType: "image/png" }, { type: "text" }]);
    expect(image.structuredContent).toMatchObject({ page: 2, pageCount: 3, dpi: 96 });

    const search = await client.callTool({ name: "search_learning_resources", arguments: { query: "SalesLineItem" } });
    expect(search.structuredContent).toMatchObject({ hits: [{ page: 1 }, { page: 2 }] });

    const badRange = await client.callTool({
      name: "get_learning_resource_pages",
      arguments: { courseId: "12345", resourceLocator: "course-resource:678", fromPage: 9 },
    });
    expect(badRange.isError).toBe(true);
    expect(badRange.content).toMatchObject([{ type: "text", text: "페이지 번호는 1부터 3 사이여야 합니다." }]);

    // 뷰어 전용 도구는 Claude(모델)에게는 숨기고, 뷰어가 이미지를 직접 받아 갈 수 있게 한다.
    const viewerTool = (await client.listTools()).tools.find((tool) => tool.name === "load_page_image_for_viewer");
    expect(viewerTool?._meta).toMatchObject({ ui: { visibility: ["app"] } });
    const viewerImage = await client.callTool({
      name: "load_page_image_for_viewer",
      arguments: { courseId: "12345", resourceLocator: "course-resource:678", page: 2, dpi: 96 },
    });
    const viewerData = (viewerImage.structuredContent as { imageData?: string }).imageData ?? "";
    expect(Buffer.from(viewerData, "base64").subarray(0, 4).toString("hex")).toBe("89504e47");

    // 그림이 필요하면 직접 그리지 말고 교재 원본 쪽을 보여 주라는 규칙이 세 군데로 전달된다.
    expect(client.getInstructions()).toContain("직접 그리지 마세요");
    // 그림은 글 사이사이 제자리에서 부르고, 링크나 파일로 다시 넣지 않게 한다.
    expect(client.getInstructions()).toContain("미리 호출하지 마세요");
    expect(client.getInstructions()).toContain("마크다운 이미지 링크");
    const imageText = (image.content as { type: string; text?: string }[]).find((item) => item.type === "text")?.text ?? "";
    expect(imageText).toContain("이미 보입니다");
    const pagesTool = (await client.listTools()).tools.find((tool) => tool.name === "get_learning_resource_pages");
    expect(pagesTool?.description).toContain("figurePages");
    expect(pagesTool?.description).toContain("기본으로 원본 쪽 이미지를 함께 보여");
    // 과목 내용을 물으면 자료를 먼저 읽고, 그림 쪽은 기본으로 원본 이미지를 넣는 흐름을 서버 안내문에 둔다.
    expect(client.getInstructions()).toContain("기억으로 답하지 말고");
    expect(client.getInstructions()).toContain("사용자가 그림을 따로 요청하지 않아도");
    const visual = await client.callTool({
      name: "get_learning_resource_pages",
      arguments: { courseId: "12345", resourceLocator: "course-resource:678", fromPage: 2, toPage: 2 },
    });
    expect(visual.structuredContent).toMatchObject({ figurePages: [2] });
    expect((visual.structuredContent as { note?: string }).note).toContain("원본 쪽을 보여 주세요");

    const prompts = (await client.listPrompts()).prompts.map((prompt) => prompt.name);
    expect(prompts).toContain("study_material");
    const prompt = await client.getPrompt({ name: "study_material", arguments: { course: "객체지향개발론", material: "note09" } });
    expect(prompt.messages[0]?.content).toMatchObject({ type: "text" });
    const text = (prompt.messages[0]?.content as { text: string }).text;
    expect(text).toContain("객체지향개발론");
    expect(text).toContain("note09");
    expect(text).toContain("직접 그리지 마세요");
  });
});

describe("LazyBrowserManager", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("필요할 때만 브라우저를 띄우고, 쓰지 않으면 일정 시간 뒤 닫는다", async () => {
    vi.useFakeTimers();
    const close = vi.fn().mockResolvedValue(undefined);
    const launch = vi.fn().mockResolvedValue({ close });
    const manager = new LazyBrowserManager(60_000, launch);

    expect(manager.isRunning).toBe(false);
    await manager.use(() => Promise.resolve(1));
    await manager.use(() => Promise.resolve(2));
    expect(launch).toHaveBeenCalledTimes(1);
    expect(manager.isRunning).toBe(true);

    await vi.advanceTimersByTimeAsync(59_000);
    expect(close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(close).toHaveBeenCalledTimes(1);
    expect(manager.isRunning).toBe(false);

    await manager.use(() => Promise.resolve(3));
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it("작업 중에는 닫지 않는다", async () => {
    vi.useFakeTimers();
    const close = vi.fn().mockResolvedValue(undefined);
    const manager = new LazyBrowserManager(1_000, vi.fn().mockResolvedValue({ close }));
    let finish: () => void = () => undefined;
    const running = manager.use(() => new Promise<void>((resolve) => { finish = resolve; }));

    await vi.advanceTimersByTimeAsync(5_000);
    expect(close).not.toHaveBeenCalled();
    finish();
    await running;
    await vi.advanceTimersByTimeAsync(1_500);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("실행에 실패하면 다음 요청에서 다시 시도한다", async () => {
    const launch = vi.fn()
      .mockRejectedValueOnce(new Error("no chromium"))
      .mockResolvedValue({ close: vi.fn().mockResolvedValue(undefined) });
    const manager = new LazyBrowserManager(1_000, launch);

    await expect(manager.use(() => Promise.resolve(1))).rejects.toThrow("no chromium");
    await expect(manager.use(() => Promise.resolve(2))).resolves.toBe(2);
    await manager.close();
  });
});

describe("launchPreferredBrowser", () => {
  const fakeBrowser = { close: vi.fn() } as unknown as Browser;

  it("설치된 Chrome을 먼저 쓴다", async () => {
    const launch = vi.fn().mockResolvedValue(fakeBrowser);
    await expect(launchPreferredBrowser("auto", launch)).resolves.toBe(fakeBrowser);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledWith({ headless: true, channel: "chrome" });
  });

  it("Chrome이 없으면 Edge, 그다음 설치된 Chromium, 마지막으로 Playwright Chromium 순서로 쓴다", async () => {
    const launch = vi.fn().mockRejectedValueOnce(new Error("no chrome")).mockResolvedValue(fakeBrowser);
    await expect(launchPreferredBrowser("auto", launch)).resolves.toBe(fakeBrowser);
    expect(launch).toHaveBeenLastCalledWith({ headless: true, channel: "msedge" });
    expect(browserAttempts("auto", "linux", (path) => path === "/usr/bin/chromium")).toEqual([
      { channel: "chrome" }, { channel: "msedge" }, { executablePath: "/usr/bin/chromium" }, {},
    ]);
    expect(browserAttempts("auto", "win32", () => true)).toEqual([{ channel: "chrome" }, { channel: "msedge" }, {}]);
  });

  it("둘 다 없으면 설치 방법을 알려주는 오류를 낸다", async () => {
    const launch = vi.fn().mockRejectedValue(new Error("missing"));
    await expect(launchPreferredBrowser("auto", launch)).rejects.toBeInstanceOf(BrowserUnavailableError);
    await expect(launchPreferredBrowser("auto", launch)).rejects.toThrow("Google Chrome을 설치");
  });

  it("환경 변수로 한쪽만 쓰게 할 수 있다", async () => {
    const launch = vi.fn().mockResolvedValue(fakeBrowser);
    await launchPreferredBrowser("chromium", launch, browserAttempts("chromium", "darwin"));
    expect(launch).toHaveBeenCalledWith({ headless: true });
    expect(parseBrowserPreference("msedge")).toBe("msedge");
    expect(parseBrowserPreference("chrome")).toBe("chrome");
    expect(parseBrowserPreference("firefox")).toBe("auto");
    expect(parseBrowserPreference(undefined)).toBe("auto");
  });
});
