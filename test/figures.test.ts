import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { detectFigurePages, type Box, type PageGraphics } from "../src/materials/figures.js";
import { extractPages, needsPageImage } from "../src/materials/pdf.js";
import { pdfjsPageGraphics } from "../src/materials/pdfjs.js";

const templateFixture = join(import.meta.dirname, "fixtures", "slides-template-7p.pdf");

const W = 960;
const H = 540;
const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
// 모든 쪽에 나오는 템플릿: 머리글 막대, 바닥줄, 로고
const template = { shapes: [box(0, 503, 960, 540), box(30, 24, 930, 26)], images: [box(847, 506, 937, 536)] };
const page = (shapes: Box[] = [], images: Box[] = []): PageGraphics => ({
  width: W,
  height: H,
  shapes: [...template.shapes, ...shapes],
  images: [...template.images, ...images],
});
const bullets = [box(59, 398, 64, 403), box(59, 377, 64, 382), box(59, 356, 64, 361), box(59, 335, 64, 340)];
const diagram = [box(60, 314, 210, 397), box(300, 314, 450, 397), box(210, 356, 300, 356)];

describe("그림 쪽 판정", () => {
  it("반복 템플릿과 글머리 기호는 그림으로 보지 않는다", () => {
    expect(detectFigurePages([page(), page(bullets), page(), page(bullets)])).toEqual([false, false, false, false]);
  });

  it("상자와 선이 세 개 이상이면 다이어그램으로 본다", () => {
    expect(detectFigurePages([page(), page(diagram), page(bullets), page()])).toEqual([false, true, false, false]);
  });

  it("테두리 상자 하나(코드 블록 등)는 그림이 아니다", () => {
    expect(detectFigurePages([page([box(45, 270, 915, 351)]), page(), page(), page()])[0]).toBe(false);
  });

  it("템플릿이 아닌 큰 이미지가 있으면 그림 쪽이다", () => {
    expect(detectFigurePages([page([], [box(45, 232, 345, 412)]), page(), page(), page()])[0]).toBe(true);
  });

  it("쪽을 거의 덮는 배경은 무시한다", () => {
    const background = box(0, 0, W, H);
    expect(detectFigurePages([page([background]), page([background]), page([background])])).toEqual([false, false, false]);
  });

  it("쪽이 적으면 템플릿을 찾지 않는다", () => {
    // 3쪽짜리에서는 반복돼도 템플릿으로 빼지 않지만, 크기 기준은 그대로 적용된다.
    expect(detectFigurePages([page(diagram), page()])).toEqual([true, false]);
  });

  it("실제 PDF에서 템플릿이 있는 슬라이드의 그림 쪽을 찾는다", async () => {
    // 1 제목, 2 글머리표, 3 클래스 다이어그램(글자 80자 이상), 4 코드 블록, 5 사진, 6 작은 다이어그램, 7 글머리표
    const figures = detectFigurePages(await pdfjsPageGraphics(templateFixture));
    expect(figures).toEqual([false, false, true, false, true, true, false]);
  });

  it("글자가 많아 kind가 text인 다이어그램 쪽도 원본 이미지가 필요한 쪽으로 본다", async () => {
    const pages = await extractPages(templateFixture);
    expect(pages[2]?.kind).toBe("text");
    expect(pages[2]?.figure).toBe(true);
    expect(pages.filter(needsPageImage).map((item) => item.page)).toEqual([3, 5, 6]);
  });
});
