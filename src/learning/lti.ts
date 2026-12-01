import { existsSync } from "node:fs";

import { chromium, type Browser, type BrowserContext, type Page, type Response } from "playwright-core";
import { z } from "zod";

import type { CanvasClient } from "../canvas/client.js";
import type { ModuleItemClassification } from "../storage/schemas.js";

/**
 * HY-ON 외부 학습도구(LTI) 강의자료실·모듈 자료에서 PDF를 찾고 받는 공용 모듈.
 */

const IdSchema = z.string().regex(/^\d+$/);
const LocatorSchema = z.string().regex(/^(course-resource|module-item):\d+$/);
const CourseResourceSchema = z.object({
  resource_id: z.union([z.string(), z.number()]).transform(String).pipe(IdSchema),
  title: z.string().min(1),
  position: z.number().int().nullable().optional(),
  published: z.boolean().nullable().optional(),
  commons_content: z.object({
    content_type: z.string().nullable().optional(),
    file_name: z.string().nullable().optional(),
  }).passthrough().optional(),
}).passthrough();
const ModuleSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String).pipe(IdSchema),
  name: z.string().min(1),
  position: z.number().int().optional(),
}).passthrough();
const ModuleItemSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String).pipe(IdSchema),
  module_id: z.union([z.string(), z.number()]).transform(String).pipe(IdSchema),
  title: z.string().min(1),
  type: z.string(),
  position: z.number().int().optional(),
}).passthrough();

export type ResourceLocation = "course_resource" | "module_item";

export interface LtiResource {
  resourceLocator: string;
  location: ResourceLocation;
  resourceId: string | null;
  moduleId: string | null;
  moduleItemId: string | null;
  moduleName: string | null;
  title: string;
  fileName: string | null;
  contentType: string | null;
  position: number | null;
  modulePosition: number | null;
  published: boolean | null;
  pdfAvailable: boolean;
  /** LMS가 준 원본 항목. 저장 전에 반드시 정리(sanitize)해야 한다. */
  raw: Record<string, unknown>;
}

export interface DownloadedPdf {
  resource: LtiResource;
  bytes: Buffer;
  headers: Record<string, string>;
}

export class LtiError extends Error {
  constructor(readonly status: number) {
    super(`learning resource status ${status}`);
    this.name = "LtiError";
  }
}

/** 어느 단계에서 실패했는지 남기는 오류. 감사 보고서에서 원인을 좁히는 데 쓴다(URL·응답 내용은 담지 않음). */
export type LtiStage = "launch" | "find_pdf" | "fetch_pdf";

export class LtiStageError extends Error {
  constructor(readonly stage: LtiStage, override readonly cause: unknown) {
    super(`learning resource failed at ${stage}`);
    this.name = "LtiStageError";
  }
}

async function stage<T>(name: LtiStage, task: () => Promise<T>): Promise<T> {
  try {
    return await task();
  } catch (error) {
    if (error instanceof LtiStageError) throw error;
    throw new LtiStageError(name, error);
  }
}

export interface BrowserProvider {
  use<T>(task: (browser: Browser) => Promise<T>): Promise<T>;
}

export type BrowserPreference = "auto" | "chrome" | "msedge" | "chromium";

/** Linux 배포판이 Chromium을 설치하는 흔한 위치. Playwright가 스스로 찾지 못하므로 직접 넘긴다. */
const SystemChromiumPaths = ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"];

export interface BrowserAttempt {
  channel?: string;
  executablePath?: string;
}

/**
 * 브라우저를 띄울 후보 순서. 학생 대부분이 쓰는 Chrome을 먼저, 그다음 Windows에 기본으로 깔린 Edge,
 * Linux에 설치된 Chromium, 마지막으로 Playwright가 내려받은 Chromium(소스로 실행하는 경우)을 쓴다.
 * CAMPUS_NEST_BROWSER=chrome|msedge|chromium으로 한쪽만 쓰게 할 수 있다.
 */
export function browserAttempts(
  preference: BrowserPreference,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): BrowserAttempt[] {
  const systemChromium = platform === "linux"
    ? SystemChromiumPaths.filter((path) => exists(path)).map((executablePath) => ({ executablePath }))
    : [];
  switch (preference) {
    case "chrome": return [{ channel: "chrome" }];
    case "msedge": return [{ channel: "msedge" }];
    case "chromium": return [...systemChromium, {}];
    default: return [{ channel: "chrome" }, { channel: "msedge" }, ...systemChromium, {}];
  }
}

export async function launchPreferredBrowser(
  preference: BrowserPreference = parseBrowserPreference(process.env["CAMPUS_NEST_BROWSER"]),
  launch: (options: { headless: boolean } & BrowserAttempt) => Promise<Browser> = (options) => chromium.launch(options),
  attempts: BrowserAttempt[] = browserAttempts(preference),
): Promise<Browser> {
  for (const attempt of attempts) {
    try {
      return await launch({ headless: true, ...attempt });
    } catch {
      // 다음 후보로 넘어간다.
    }
  }
  throw new BrowserUnavailableError();
}

export function parseBrowserPreference(value: string | undefined): BrowserPreference {
  return value === "chrome" || value === "msedge" || value === "chromium" ? value : "auto";
}

export class BrowserUnavailableError extends Error {
  constructor() {
    super("강의자료를 받을 브라우저를 찾지 못했습니다. Google Chrome을 설치한 뒤 Claude를 다시 시작하세요. (Windows는 Microsoft Edge, Linux는 Chromium도 쓸 수 있습니다.)");
    this.name = "BrowserUnavailableError";
  }
}

/**
 * 필요할 때만 브라우저를 띄우고, 마지막 사용 후 idleMs 동안 쓰지 않으면 닫는다. 로컬 모드용.
 * 사용 중인 작업이 있으면 닫지 않는다.
 */
export class LazyBrowserManager implements BrowserProvider {
  private browser: Promise<Browser> | null = null;
  private active = 0;
  private idleTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly idleMs = 5 * 60_000,
    private readonly launch: () => Promise<Browser> = () => launchPreferredBrowser(),
  ) {}

  async use<T>(task: (browser: Browser) => Promise<T>): Promise<T> {
    this.active += 1;
    this.clearIdleTimer();
    try {
      this.browser ??= this.launch().catch((error: unknown) => {
        this.browser = null;
        throw error;
      });
      return await task(await this.browser);
    } finally {
      this.active -= 1;
      if (this.active === 0) this.scheduleClose();
    }
  }

  get isRunning(): boolean {
    return this.browser !== null;
  }

  async close(): Promise<void> {
    this.clearIdleTimer();
    const current = this.browser;
    this.browser = null;
    if (current) await (await current).close().catch(() => undefined);
  }

  private scheduleClose(): void {
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.active === 0) void this.close();
    }, this.idleMs);
    this.idleTimer.unref();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}

interface ModuleCandidate {
  moduleId: string;
  moduleItemId: string;
  moduleName: string;
  title: string;
  position: number | null;
  modulePosition: number | null;
  raw: Record<string, unknown>;
}

interface ResourceSession {
  context: BrowserContext;
  page: Page;
  resource: LtiResource;
  pdfResponse?: Response;
}

const MaxPdfBytes = 75 * 1024 * 1024;

/** PDF가 아니었던 모듈 항목을 다시 열어 볼 때까지의 기간 */
export const NotPdfRecheckMs = 7 * 24 * 60 * 60 * 1000;

/** 모듈 항목 판별 결과를 저장하는 곳. 로컬 모드에서는 MaterialStore가 과목 폴더에 저장한다. */
export interface ModuleItemKindStore {
  readModuleItemKinds(courseId: string): Promise<Record<string, ModuleItemClassification>>;
  writeModuleItemKinds(courseId: string, items: Record<string, ModuleItemClassification>): Promise<void>;
}

export interface LtiResourceFetcherOptions {
  moduleItemKinds?: ModuleItemKindStore;
  now?: () => Date;
}

export interface ListResourcesOptions {
  /** PDF가 아니라고 기억해 둔 모듈 항목도 다시 열어 본다. */
  recheck?: boolean;
}

export interface ModuleCheckPlan<T extends { moduleItemId: string }> {
  /** 예전에 PDF로 확인돼 다시 열지 않는 항목 */
  knownPdf: T[];
  /** 브라우저로 열어 확인할 항목 */
  check: T[];
  /** 이번 조회에서 그대로 유지할 판별 결과 */
  keep: Record<string, ModuleItemClassification>;
}

/** 저장된 판별 결과를 보고 이번에 열어 볼 모듈 항목을 고른다. 지금 모듈에 없는 항목의 결과는 버린다. */
export function planModuleChecks<T extends { moduleItemId: string }>(
  candidates: readonly T[],
  known: Readonly<Record<string, ModuleItemClassification>>,
  now: Date,
  recheck: boolean,
): ModuleCheckPlan<T> {
  const plan: ModuleCheckPlan<T> = { knownPdf: [], check: [], keep: {} };
  for (const candidate of candidates) {
    const previous = known[candidate.moduleItemId];
    if (previous?.kind === "pdf") {
      plan.knownPdf.push(candidate);
      plan.keep[candidate.moduleItemId] = previous;
      continue;
    }
    const age = previous ? now.getTime() - new Date(previous.checkedAt).getTime() : Number.POSITIVE_INFINITY;
    if (previous?.kind === "not_pdf" && !recheck && age >= 0 && age < NotPdfRecheckMs) {
      plan.keep[candidate.moduleItemId] = previous;
      continue;
    }
    plan.check.push(candidate);
  }
  return plan;
}

function moduleResource(candidate: ModuleCandidate): LtiResource {
  return {
    resourceLocator: `module-item:${candidate.moduleItemId}`,
    location: "module_item",
    resourceId: null,
    moduleId: candidate.moduleId,
    moduleItemId: candidate.moduleItemId,
    moduleName: candidate.moduleName,
    title: candidate.title,
    fileName: null,
    contentType: "application/pdf",
    position: candidate.position,
    modulePosition: candidate.modulePosition,
    published: null,
    pdfAvailable: true,
    raw: candidate.raw,
  };
}

export class LtiResourceFetcher {
  private readonly canvasOrigin: string;
  private readonly moduleItemKinds: ModuleItemKindStore | undefined;
  private readonly now: () => Date;

  constructor(
    private readonly client: CanvasClient,
    canvasBaseUrl: string,
    private readonly browsers: BrowserProvider,
    private readonly maxPages = 10,
    options: LtiResourceFetcherOptions = {},
  ) {
    this.canvasOrigin = new URL(canvasBaseUrl).origin;
    this.moduleItemKinds = options.moduleItemKinds;
    this.now = options.now ?? (() => new Date());
  }

  /**
   * 강의자료실과 주차별 모듈에서 열람 가능한 PDF 목록을 찾는다.
   *
   * 모듈 항목은 열어 봐야 PDF인지 알 수 있어 항목마다 몇 초씩 걸린다. 그래서 판별 결과를 저장해 두고,
   * PDF로 확인된 항목은 다시 열지 않고, PDF가 아닌 항목은 일주일 동안 건너뛴다. recheck면 PDF가 아니었던 항목을 다시 연다.
   */
  async listResources(courseId: string, options: ListResourcesOptions = {}): Promise<LtiResource[]> {
    IdSchema.parse(courseId);
    return this.browsers.use(async (browser) => {
      const courseResources = await this.loadCourseResources(browser, courseId).catch((error: unknown) => {
        if (error instanceof LtiError && error.status === 404) return [];
        throw error;
      });
      // 강의자료실에는 hwp·docx 같은 파일도 있다. 지금은 PDF만 받을 수 있으므로 목록에서 뺀다.
      const pdfCourseResources = courseResources.filter((resource) => resource.pdfAvailable);
      const candidates = await this.loadModuleCandidates(courseId);
      const known = this.moduleItemKinds ? await this.moduleItemKinds.readModuleItemKinds(courseId) : {};
      const plan = planModuleChecks(candidates, known, this.now(), options.recheck ?? false);
      const checkedAt = this.now().toISOString();
      const outcomes = await mapConcurrent(plan.check, 5, async (candidate) => {
        try {
          const session = await this.openModulePdf(browser, courseId, candidate, 12_000);
          if (!session) return { candidate, kind: "not_pdf" as const };
          await session.context.close();
          return { candidate, kind: "pdf" as const };
        } catch {
          // 일시적인 실패일 수 있으므로 판별 결과를 남기지 않고 다음 목록 조회 때 다시 연다.
          return { candidate, kind: null };
        }
      });
      const kinds = { ...plan.keep };
      for (const outcome of outcomes) {
        if (outcome.kind) kinds[outcome.candidate.moduleItemId] = { kind: outcome.kind, checkedAt };
      }
      if (this.moduleItemKinds) await this.moduleItemKinds.writeModuleItemKinds(courseId, kinds);
      const moduleResources = [
        ...plan.knownPdf,
        ...outcomes.filter((outcome) => outcome.kind === "pdf").map((outcome) => outcome.candidate),
      ].map(moduleResource);
      return [...pdfCourseResources, ...moduleResources].sort(compareResources);
    });
  }

  /** 자료 하나의 원본 PDF를 받는다. MIME·크기·파일 서명을 확인한다. */
  async downloadPdf(courseId: string, locator: string): Promise<DownloadedPdf> {
    IdSchema.parse(courseId);
    LocatorSchema.parse(locator);
    return this.browsers.use(async (browser) => {
      const session = await stage("launch", () => this.openResource(browser, courseId, locator));
      try {
        const pdfResponse = session.pdfResponse ?? await stage("find_pdf", () => clickAndWaitForPdf(session));
        return await stage("fetch_pdf", async () => {
          const pdfUrl = new URL(pdfResponse.url());
          if (!isAllowedPdf(pdfUrl)) throw new LtiError(502);
          const download = await session.context.request.get(pdfUrl.toString(), { failOnStatusCode: false, timeout: 60_000 });
          const bytes = await download.body();
          const headers = download.headers();
          if (download.status() !== 200) throw new LtiError(download.status());
          if (!(headers["content-type"] ?? "").toLowerCase().startsWith("application/pdf")
            || bytes.length === 0 || bytes.length > MaxPdfBytes
            || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw new LtiError(502);
          return { resource: session.resource, bytes, headers };
        });
      } finally {
        await session.context.close();
      }
    });
  }

  private async openResource(browser: Browser, courseId: string, locator: string): Promise<ResourceSession> {
    const [kind, id] = LocatorSchema.parse(locator).split(":") as [string, string];
    if (kind === "course-resource") {
      const session = await this.openCourseResources(browser, courseId);
      const resource = session.resources.find((item) => item.resourceId === id);
      if (!resource) {
        await session.context.close();
        throw new LtiError(404);
      }
      return { context: session.context, page: session.page, resource };
    }
    const candidate = (await this.loadModuleCandidates(courseId)).find((item) => item.moduleItemId === id);
    if (!candidate) throw new LtiError(404);
    const session = await this.openModulePdf(browser, courseId, candidate, 45_000);
    if (!session) throw new LtiError(404);
    return session;
  }

  private async loadCourseResources(browser: Browser, courseId: string): Promise<LtiResource[]> {
    const session = await this.openCourseResources(browser, courseId);
    await session.context.close();
    return session.resources;
  }

  private async openCourseResources(browser: Browser, courseId: string): Promise<{
    context: BrowserContext; page: Page; resources: LtiResource[];
  }> {
    const tabs = await this.client.getAllPages<Record<string, unknown>>(`/api/v1/courses/${encodeURIComponent(courseId)}/tabs`, {}, this.maxPages);
    const tab = tabs.items.find((item) => item["label"] === "강의자료실" && typeof item["id"] === "string");
    const toolId = typeof tab?.["id"] === "string" ? /^context_external_tool_(\d+)$/.exec(tab["id"])?.[1] : undefined;
    if (!toolId) throw new LtiError(404);
    const launch = await this.client.getJson<Record<string, unknown>>(
      `/api/v1/courses/${encodeURIComponent(courseId)}/external_tools/sessionless_launch`,
      { id: toolId, launch_type: "course_navigation" },
    );
    const context = await this.newReadOnlyContext(browser);
    const page = await context.newPage();
    try {
      const responsePromise = page.waitForResponse((response) => {
        try {
          const url = new URL(response.url());
          return url.origin === this.canvasOrigin && url.pathname.endsWith("/resources_db") && response.status() === 200;
        } catch { return false; }
      }, { timeout: 30_000 });
      await page.goto(this.trustedLaunchUrl(launch["url"]).toString(), { waitUntil: "domcontentloaded", timeout: 30_000 });
      const raw = await (await responsePromise).json() as unknown;
      if (!Array.isArray(raw)) throw new LtiError(502);
      const resources = raw.flatMap((item): LtiResource[] => {
        const parsed = CourseResourceSchema.safeParse(item);
        if (!parsed.success) return [];
        return [{
          resourceLocator: `course-resource:${parsed.data.resource_id}`,
          location: "course_resource",
          resourceId: parsed.data.resource_id,
          moduleId: null,
          moduleItemId: null,
          moduleName: null,
          title: parsed.data.title,
          fileName: parsed.data.commons_content?.file_name ?? null,
          contentType: parsed.data.commons_content?.content_type ?? null,
          position: parsed.data.position ?? null,
          modulePosition: null,
          published: parsed.data.published ?? null,
          pdfAvailable: isPdfCourseResource(parsed.data.commons_content?.content_type, parsed.data.commons_content?.file_name),
          raw: item as Record<string, unknown>,
        }];
      }).sort(compareResources);
      return { context, page, resources };
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  private async loadModuleCandidates(courseId: string): Promise<ModuleCandidate[]> {
    const page = await this.client.getAllPages<unknown>(`/api/v1/courses/${encodeURIComponent(courseId)}/modules`, {}, this.maxPages);
    const modules = page.items.flatMap((item) => {
      const parsed = ModuleSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
    return (await mapConcurrent(modules, 4, async (module) => {
      const itemsPage = await this.client.getAllPages<unknown>(
        `/api/v1/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(module.id)}/items`,
        {},
        this.maxPages,
      );
      return itemsPage.items.flatMap((item): ModuleCandidate[] => {
        const parsed = ModuleItemSchema.safeParse(item);
        if (!parsed.success || parsed.data.type !== "ExternalTool") return [];
        // 동영상 강의 같은 문서가 아닌 항목은 브라우저로 열지 않는다(열람·출석 기록 방지, 시간 절약).
        if (isNonDocumentModuleItem(item as Record<string, unknown>)) return [];
        return [{
          moduleId: parsed.data.module_id,
          moduleItemId: parsed.data.id,
          moduleName: module.name,
          title: parsed.data.title,
          position: parsed.data.position ?? null,
          modulePosition: module.position ?? null,
          raw: item as Record<string, unknown>,
        }];
      });
    })).flat();
  }

  private async openModulePdf(
    browser: Browser,
    courseId: string,
    candidate: ModuleCandidate,
    timeoutMs: number,
  ): Promise<ResourceSession | null> {
    const launch = await this.client.getJson<Record<string, unknown>>(
      `/api/v1/courses/${encodeURIComponent(courseId)}/external_tools/sessionless_launch`,
      { launch_type: "module_item", module_item_id: candidate.moduleItemId },
    );
    const context = await this.newReadOnlyContext(browser);
    const page = await context.newPage();
    try {
      const responsePromise = page.waitForResponse((response) => {
        try {
          return response.request().method() === "GET" && response.status() >= 200 && response.status() < 300
            && isAllowedPdf(new URL(response.url()))
            && (response.headers()["content-type"] ?? "").toLowerCase().startsWith("application/pdf");
        } catch { return false; }
      }, { timeout: timeoutMs }).catch(() => null);
      await page.goto(this.trustedLaunchUrl(launch["url"]).toString(), { waitUntil: "domcontentloaded", timeout: 30_000 });
      const pdfResponse = await responsePromise;
      if (!pdfResponse) {
        await context.close();
        return null;
      }
      return {
        context,
        page,
        pdfResponse,
        resource: moduleResource(candidate),
      };
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  /**
   * 읽기 전용 브라우저 세션을 만든다. 규칙은 탭이 아니라 세션 전체에 걸어서, 자료를 누를 때 열리는 새 탭에도 적용된다.
   * - GET만 허용하고, 같은 Canvas 호스트의 최초 LTI 진입 POST 한 번만 예외로 둔다.
   * - 동영상·음성(media) 요청은 GET이어도 막는다. 강의 영상을 재생하지 않아 시청 기록이 생기지 않고 대역폭도 쓰지 않는다.
   */
  private async newReadOnlyContext(browser: Browser): Promise<BrowserContext> {
    const context = await browser.newContext({ serviceWorkers: "block" });
    let allowedHandshake = false;
    await context.route("**/*", async (route) => {
      const request = route.request();
      if (request.resourceType() === "media" || isMediaUrl(request.url())) return route.abort("blockedbyclient");
      if (request.method() === "GET") return route.continue();
      try {
        const url = new URL(request.url());
        if (!allowedHandshake && request.method() === "POST" && request.isNavigationRequest()
          && url.protocol === "https:" && url.origin === this.canvasOrigin) {
          allowedHandshake = true;
          return route.continue();
        }
      } catch { /* Invalid request URLs are blocked below. */ }
      return route.abort("blockedbyclient");
    });
    return context;
  }

  private trustedLaunchUrl(value: unknown): URL {
    if (typeof value !== "string") throw new LtiError(502);
    const url = new URL(value);
    if (url.protocol !== "https:" || url.origin !== this.canvasOrigin) throw new LtiError(502);
    return url;
  }
}

async function clickAndWaitForPdf(session: ResourceSession): Promise<Response> {
  // 자료를 누르면 PDF가 새 탭(팝업)에서 열릴 수 있으므로 페이지가 아니라 컨텍스트 전체의 응답을 기다린다.
  const responsePromise = waitForContextResponse(session.context, (response) => {
    try {
      return response.request().method() === "GET"
        && response.status() >= 200 && response.status() < 300
        && isAllowedPdf(new URL(response.url()));
    }
    catch { return false; }
  }, 45_000);
  try {
    await session.page.getByText(session.resource.title, { exact: true }).first().click({ noWaitAfter: true, timeout: 10_000 });
  } catch (error) {
    responsePromise.cancel();
    throw error;
  }
  return responsePromise.promise;
}

function waitForContextResponse(
  context: BrowserContext,
  predicate: (response: Response) => boolean,
  timeoutMs: number,
): { promise: Promise<Response>; cancel: () => void } {
  let cancel: () => void = () => undefined;
  const promise = new Promise<Response>((resolve, reject) => {
    const onResponse = (response: Response) => {
      if (!predicate(response)) return;
      cleanup();
      resolve(response);
    };
    const timer = setTimeout(() => {
      cleanup();
      const error = new Error(`PDF 응답을 ${timeoutMs}ms 안에 받지 못했습니다.`);
      error.name = "TimeoutError";
      reject(error);
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      context.off("response", onResponse);
    };
    cancel = () => {
      cleanup();
      reject(new Error("cancelled"));
    };
    context.on("response", onResponse);
  });
  promise.catch(() => undefined);
  return { promise, cancel };
}

/**
 * 강의자료실 자료가 PDF인지. 감사에서 확인한 종류 값은 "pdf"와 "file"(hwp·docx 등)이다.
 * 종류가 "file"이어도 파일 이름이 .pdf면 PDF로 본다.
 */
export function isPdfCourseResource(contentType: string | null | undefined, fileName: string | null | undefined): boolean {
  if ((contentType ?? "").trim().toLowerCase().includes("pdf")) return true;
  return /\.pdf$/i.test((fileName ?? "").trim());
}

/**
 * 열어 보지 않아도 PDF가 아니라고 알 수 있는 모듈 항목(동영상 강의).
 *
 * 2026-12-01 audit:modules(1과목, 외부 학습도구 20개: PDF 13, 아님 7) 결과:
 * - 주소 모양과 API 필드 값은 PDF와 동영상이 같아 구분 신호가 아님
 * - 제목에 video·vod가 있으면 PDF 0 / 아님 3, 동영상 확장자가 있으면 PDF 0 / 아님 1
 * 그래서 제목으로 거른다. 다만 "Video Compression.pdf"처럼 문서 확장자가 붙은 제목은 문서로 보고 거르지 않는다.
 * '영상'은 "영상처리" 같은 과목 자료 제목과 겹칠 수 있어 쓰지 않고, '동영상'·'녹화 강의'만 쓴다.
 */
export function isNonDocumentModuleItem(raw: Record<string, unknown>): boolean {
  const title = typeof raw["title"] === "string" ? raw["title"].toLowerCase() : "";
  const urls = [raw["external_url"], raw["url"], raw["html_url"]]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
  if (MediaExtension.test(urls) || MediaExtension.test(title)) return true;
  if (DocumentExtension.test(title)) return false;
  return VideoTitleWords.test(title);
}

const MediaExtension = /\.(mp4|m4v|mov|webm|m3u8|mp3|m4a|avi|wmv)(\?|$|\s|\))/;
const DocumentExtension = /\.(pdf|pptx?|docx?|hwpx?|xlsx?)(\s|$|\))/;
const VideoTitleWords = /\b(video|vod)\b|동영상|녹화\s*강의|녹화본/;

function isMediaUrl(value: string): boolean {
  try {
    return /\.(mp4|m4v|mov|webm|m3u8|ts|mp3|m4a|aac)$/i.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

export function isAllowedPdf(url: URL): boolean {
  return url.protocol === "https:" && url.hostname === "hycms.hanyang.ac.kr" && url.pathname.endsWith("/original.pdf");
}

export function compareResources(left: LtiResource, right: LtiResource): number {
  if (left.location !== right.location) return left.location === "course_resource" ? -1 : 1;
  const moduleOrder = (left.modulePosition ?? Number.MAX_SAFE_INTEGER) - (right.modulePosition ?? Number.MAX_SAFE_INTEGER);
  return moduleOrder || (left.position ?? Number.MAX_SAFE_INTEGER) - (right.position ?? Number.MAX_SAFE_INTEGER);
}

export async function mapConcurrent<T, R>(items: readonly T[], concurrency: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await mapper(items[index] as T);
    }
  }));
  return results;
}
