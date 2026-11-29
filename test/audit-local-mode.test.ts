import { describe, expect, it } from "vitest";

import {
  charHistogram,
  collectKeyPaths,
  freshnessCandidates,
  headerPresence,
  kindDistribution,
  sizeBucket,
} from "../src/audit/local-mode.js";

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
    expect(charHistogram([0, 10, 50, 120, 900])).toEqual({ "0": 1, "1-39": 1, "40-79": 1, "80-199": 1, "200+": 1 });
    expect(sizeBucket(500_000)).toBe("<1MB");
    expect(sizeBucket(3 * 1024 * 1024)).toBe("1-5MB");
    expect(sizeBucket(30 * 1024 * 1024)).toBe(">=20MB");
  });
});
