import { describe, expect, it } from "vitest";

import { urlSignature } from "../src/audit/local-mode.js";
import { UnsupportedLmsError, UnsupportedLmsFetcher } from "../src/learning/local.js";
import { isNonDocumentModuleItem } from "../src/learning/lti.js";

describe("모듈 항목 거르기", () => {
  it("동영상 파일을 가리키는 항목은 열지 않는다", () => {
    expect(isNonDocumentModuleItem({ external_url: "https://cdn.example.edu/lecture/week1.mp4" })).toBe(true);
    expect(isNonDocumentModuleItem({ external_url: "https://cdn.example.edu/live/index.m3u8?token=x" })).toBe(true);
  });

  it("신호가 없는 항목은 그대로 열어 본다", () => {
    expect(isNonDocumentModuleItem({ external_url: "https://learning.example.edu/learningx/lti/items/12/view" })).toBe(false);
    expect(isNonDocumentModuleItem({})).toBe(false);
  });
});

describe("urlSignature", () => {
  it("숫자·긴 해시를 지우고 쿼리는 키 이름만 남긴다", () => {
    expect(urlSignature("https://learning.example.edu/learningx/lti/items/12345/view?token=secret&type=movie"))
      .toBe("learning.example.edu/learningx/lti/items/:id/view?token&type");
    expect(urlSignature("https://x.example.edu/c/0123456789abcdef0123/a")).toBe("x.example.edu/c/:hash/a");
    expect(urlSignature(undefined)).toBe("(없음)");
  });
});

describe("HY-ON이 아닌 학교", () => {
  it("강의자료 도구는 브라우저 없이 바로 안내한다", async () => {
    const fetcher = new UnsupportedLmsFetcher();
    await expect(fetcher.listResources()).rejects.toBeInstanceOf(UnsupportedLmsError);
    await expect(fetcher.downloadPdf()).rejects.toThrow("HY-ON");
  });
});
