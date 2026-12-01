import { describe, expect, it } from "vitest";

import {
  countBy,
  fileExtension,
  pickSample,
  typeLabel,
  charHistogram,
  collectKeyPaths,
  freshnessCandidates,
  headerPresence,
  figureDistribution,
  kindDistribution,
  sizeBucket,
  summarizeError,
} from "../src/audit/local-mode.js";
import { LtiError, LtiStageError } from "../src/learning/lti.js";

describe("로컬 모드 감사 요약", () => {
  const items = [
    { resource_id: 1, title: "비밀 제목", commons_content: { file_name: "a.pdf", size: 10, updated_at: "2026-01-01" } },
    { resource_id: 2, published: true, created_at: "2026-01-01", nested: { deep: { deeper: 1 } } },
  ];

  it("값 없이 필드 경로만 모은다", () => {
    const paths = collectKeyPaths(items);

    expect(paths).toEqual([
      "commons_content",
      "commons_content.file_name",
      "commons_content.size",
      "commons_content.updated_at",
      "created_at",
      "nested",
      "nested.deep",
      "published",
      "resource_id",
      "title",
    ]);
    expect(JSON.stringify(paths)).not.toContain("비밀 제목");
    expect(JSON.stringify(paths)).not.toContain("a.pdf");
  });

  it("갱신 판단에 쓸 만한 필드를 고른다", () => {
    expect(freshnessCandidates(collectKeyPaths(items))).toEqual([
      "commons_content.size",
      "commons_content.updated_at",
      "created_at",
    ]);
  });

  it("헤더는 값 없이 있음/없음만 남긴다", () => {
    expect(headerPresence({ "Last-Modified": "x", "content-length": "1", "set-cookie": "secret" })).toEqual({
      lastModified: true,
      etag: false,
      contentLength: true,
      cacheControl: false,
    });
  });

  it("쪽 종류·글자 수·크기를 구간으로 센다", () => {
    expect(kindDistribution(["text", "text", "visual", "empty"])).toEqual({ text: 2, visual: 1, empty: 1 });
    expect(figureDistribution([
      { kind: "text", figure: true },
      { kind: "text", figure: false },
      { kind: "visual", figure: true },
      { kind: "empty", figure: false },
      { kind: "text" },
    ])).toEqual({ figure: 2, textFigure: 1, visualWithoutFigure: 1, unknown: 1 });
    expect(charHistogram([0, 10, 50, 120, 900])).toEqual({ "0": 1, "1-39": 1, "40-79": 1, "80-199": 1, "200+": 1 });
    expect(sizeBucket(500_000)).toBe("<1MB");
    expect(sizeBucket(3 * 1024 * 1024)).toBe("1-5MB");
    expect(sizeBucket(30 * 1024 * 1024)).toBe(">=20MB");
  });
});

describe("오류 요약", () => {
  it("단계와 원인 종류만 남기고 메시지 원문은 남기지 않는다", () => {
    const cause = Object.assign(new Error("locator.click: Timeout 10000ms exceeded waiting for getByText('비밀 제목')"), { name: "TimeoutError" });
    const summary = summarizeError(new LtiStageError("find_pdf", cause), "download");

    expect(summary).toEqual({ stage: "download.find_pdf", name: "TimeoutError", hint: "자료 제목 클릭 실패" });
    expect(JSON.stringify(summary)).not.toContain("비밀 제목");
  });

  it("poppler 실행 파일이 없으면 알려준다", () => {
    const error = Object.assign(new Error("spawn pdfinfo ENOENT"), { code: "ENOENT", path: "pdfinfo" });
    expect(summarizeError(error, "extract")).toEqual({ stage: "extract", name: "Error", code: "ENOENT", hint: "pdfinfo 실행 파일 없음" });
  });

  it("HTTP 상태 코드를 남긴다", () => {
    expect(summarizeError(new LtiStageError("fetch_pdf", new LtiError(403)), "download"))
      .toMatchObject({ stage: "download.fetch_pdf", name: "LtiError", status: 403 });
  });
});

describe("자료 종류 요약", () => {
  it("짧은 분류값만 남기고 긴 문자열은 기타로 묶는다", () => {
    expect(typeLabel("PDF")).toBe("pdf");
    expect(typeLabel("application/pdf")).toBe("application/pdf");
    expect(typeLabel("3주차 강의 슬라이드")).toBe("기타");
    expect(typeLabel(null)).toBe("없음");
  });

  it("파일 이름에서 확장자만 꺼낸다", () => {
    expect(fileExtension("week3.PDF")).toBe("pdf");
    expect(fileExtension("lecture")).toBe("없음");
    expect(fileExtension(null)).toBe("없음");
  });

  it("PDF로 보이는 자료를 먼저 고른다", () => {
    const items = [
      { id: 1, contentType: "movie", fileName: "a.mp4" },
      { id: 2, contentType: null, fileName: "b.pdf" },
    ];
    expect(pickSample(items)?.id).toBe(2);
    expect(pickSample([items[0]!])?.id).toBe(1);
    expect(countBy(items, (item) => fileExtension(item.fileName))).toEqual({ mp4: 1, pdf: 1 });
  });
});
