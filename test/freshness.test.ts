import { describe, expect, it } from "vitest";

import { isPdfCourseResource } from "../src/learning/lti.js";
import { checkFreshness, freshnessKey } from "../src/storage/freshness.js";
import type { MetaFile } from "../src/storage/schemas.js";
import type { ListingItem } from "../src/storage/store.js";

function listing(location: ListingItem["location"], raw: Record<string, unknown>): ListingItem {
  const course = location === "course_resource";
  return {
    resourceLocator: course ? "course-resource:678" : "module-item:901",
    location,
    resourceId: course ? "678" : null,
    moduleId: course ? null : "50",
    moduleItemId: course ? null : "901",
    moduleName: null,
    title: "note05",
    fileName: null,
    position: 1,
    modulePosition: null,
    published: true,
    raw,
  };
}

function meta(item: ListingItem, freshness: MetaFile["freshness"]): MetaFile {
  return { resourceLocator: item.resourceLocator, freshness } as MetaFile;
}

describe("캐시 갱신 기준", () => {
  it("강의자료실은 content_id, 모듈은 ETag, 그다음 Last-Modified를 기록한다", () => {
    expect(freshnessKey(listing("course_resource", { commons_content: { content_id: 42 } }), { ETag: "\"x\"" }))
      .toEqual({ method: "listing_field", value: "commons_content.content_id=42" });
    expect(freshnessKey(listing("module_item", { content_id: 7 }), { ETag: "\"x\"" }))
      .toEqual({ method: "http_headers", value: "etag=\"x\"" });
    expect(freshnessKey(listing("module_item", {}), { "last-modified": "Mon, 30 Nov 2026 00:00:00 GMT" }))
      .toEqual({ method: "http_headers", value: "last-modified=Mon, 30 Nov 2026 00:00:00 GMT" });
    expect(freshnessKey(listing("module_item", {}), {})).toEqual({ method: null, value: null });
  });

  it("강의자료실 content_id가 바뀌면 다시 받아야 한다", () => {
    const before = listing("course_resource", { commons_content: { content_id: "42" } });
    const saved = meta(before, freshnessKey(before, {}));
    expect(checkFreshness(saved, before).stale).toBe(false);
    expect(checkFreshness(saved, listing("course_resource", { commons_content: { content_id: "43" } })).stale).toBe(true);
    // 목록에서 값이 빠지면 판단할 근거가 없으므로 그대로 쓴다.
    expect(checkFreshness(saved, listing("course_resource", {})).stale).toBe(false);
  });

  it("모듈 항목은 목록만으로 바뀐 걸 알 수 없어 그대로 쓴다", () => {
    const item = listing("module_item", {});
    expect(checkFreshness(meta(item, { method: "http_headers", value: "etag=\"x\"" }), item).stale).toBe(false);
  });
});

describe("강의자료실 PDF 판별", () => {
  it("종류가 pdf이거나 파일 이름이 .pdf면 PDF로 본다", () => {
    expect(isPdfCourseResource("pdf", "a.hwp")).toBe(true);
    expect(isPdfCourseResource("file", "week3.PDF")).toBe(true);
    expect(isPdfCourseResource("file", "report.hwp")).toBe(false);
    expect(isPdfCourseResource(null, null)).toBe(false);
  });
});
