import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { bigramSimilarity, compareEngineTexts } from "../src/audit/local-mode.js";
import { classifyPage, countChars, defaultPdfEngine, extractPages, getPageCount, renderPage } from "../src/materials/pdf.js";

const fixture = join(import.meta.dirname, "fixtures", "slides-3p.pdf");

function hasPoppler(): boolean {
  try {
    execFileSync("pdfinfo", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("PDF 페이지 처리", () => {
  it("페이지 수를 읽는다", async () => {
    expect(await getPageCount(fixture)).toBe(3);
  });

  it("페이지별 텍스트를 나누고 종류를 판정한다", async () => {
    const pages = await extractPages(fixture);

    expect(pages.map((page) => page.page)).toEqual([1, 2, 3]);
    expect(pages.map((page) => page.kind)).toEqual(["text", "visual", "empty"]);
    expect(pages[0]?.text).toContain("whole이 part의 라이프타임을 책임진다");
    expect(pages[0]?.text).toContain("Composition aggregation");
    expect(pages[1]?.text).toContain("SalesLineItem");
    expect(pages[2]?.text).toBe("");
    expect(pages[2]?.chars).toBe(0);
  });

  it("공백을 빼고 글자 수를 센다", () => {
    expect(countChars(" a b\n\t c ")).toBe(3);
    expect(countChars("한 글")).toBe(2);
  });

  it("글자 수 기준으로 kind를 정한다", () => {
    expect(classifyPage(0)).toBe("empty");
    expect(classifyPage(79)).toBe("visual");
    expect(classifyPage(80)).toBe("text");
  });

  it("요청한 페이지만 PNG로 그린다", async () => {
    const image = await renderPage(fixture, 2, 96);

    expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    // 16:9 슬라이드를 96 DPI로 그리면 가로가 약 960px
    expect(image.readUInt32BE(16)).toBeGreaterThan(900);
    expect(image.readUInt32BE(16)).toBeLessThan(1_100);
  });

  it("범위를 벗어난 페이지는 거부한다", async () => {
    await expect(renderPage(fixture, 4, 96)).rejects.toThrow("1부터 3 사이");
  });
});

describe("PDF 엔진", () => {
  it("기본은 pdf.js이고 환경 변수로 poppler를 고를 수 있다", () => {
    expect(defaultPdfEngine(undefined)).toBe("pdfjs");
    expect(defaultPdfEngine("POPPLER")).toBe("poppler");
    expect(defaultPdfEngine("something")).toBe("pdfjs");
  });

  it.runIf(hasPoppler())("pdf.js와 poppler가 같은 쪽 종류와 비슷한 텍스트를 낸다", async () => {
    const pdfjs = await extractPages(fixture, "pdfjs");
    const poppler = await extractPages(fixture, "poppler");
    const comparison = compareEngineTexts(pdfjs, poppler);
    expect(comparison.kindAgree).toBe(3);
    expect(comparison.similarity).toBeGreaterThan(0.95);
    const image = await renderPage(fixture, 1, 96, "poppler");
    expect(image.subarray(0, 4).toString("hex")).toBe("89504e47");
  });

  it("텍스트 유사도는 공백을 무시하고 0~1 사이로 잰다", () => {
    expect(bigramSimilarity("가 나다", "가나 다")).toBe(1);
    expect(bigramSimilarity("", "")).toBe(1);
    expect(bigramSimilarity("abc", "xyz")).toBe(0);
  });
});
