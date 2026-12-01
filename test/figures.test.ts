import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { detectFigurePages, explainFigurePages, type Box, type InkPage, type PageGraphics } from "../src/materials/figures.js";
import { extractPages, needsPageImage } from "../src/materials/pdf.js";
import { pdfjsInkPages, pdfjsPageGraphics } from "../src/materials/pdfjs.js";

const fixture = (name: string) => join(import.meta.dirname, "fixtures", name);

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
const blank = (): InkPage => ({ width: 40, height: 40, ink: new Uint8Array(1600) });
const inks = (count: number) => Array.from({ length: count }, blank);
const bullets = [box(59, 398, 64, 403), box(59, 377, 64, 382), box(59, 356, 64, 361), box(59, 335, 64, 340)];
const diagram = [box(60, 314, 210, 397), box(300, 314, 450, 397), box(210, 356, 300, 356)];
const textBoxes = [box(45, 270, 915, 351), box(45, 150, 915, 230), box(60, 400, 600, 402)];

describe("그림 쪽 판정 (도형)", () => {
  it("반복 템플릿과 글머리 기호는 그림으로 보지 않는다", () => {
    expect(detectFigurePages([page(), page(bullets), page(), page(bullets)], inks(4))).toEqual([false, false, false, false]);
  });

  it("좁은 상자와 선이 세 개 이상이면 다이어그램으로 본다", () => {
    expect(detectFigurePages([page(), page(diagram), page(bullets), page()], inks(4))).toEqual([false, true, false, false]);
  });

  it("쪽 너비의 절반 가까이 되는 넓은 상자·밑줄(강조 상자, 코드 블록, 제목 밑줄)은 몇 개든 그림이 아니다", () => {
    const evidence = explainFigurePages([page(textBoxes), page(), page(), page()], inks(4))[0];
    expect(evidence).toMatchObject({ figure: false, diagramShapes: 0, wideShapes: 3 });
  });

  it("템플릿이 아닌 큰 이미지가 있으면 그림 쪽이다", () => {
    expect(detectFigurePages([page([], [box(45, 232, 345, 412)]), page(), page(), page()], inks(4))[0]).toBe(true);
  });

  it("쪽을 거의 덮는 배경은 무시한다", () => {
    const background = box(0, 0, W, H);
    expect(detectFigurePages([page([background]), page([background]), page([background])], inks(3))).toEqual([false, false, false]);
  });
});

describe("그림 쪽 판정 (잉크)", () => {
  it("글자를 지우고 남은 잉크가 많으면(사진·스캔) 도형이 없어도 그림 쪽이다", () => {
    const photo = blank();
    photo.ink.fill(1, 0, 400); // 40x40 중 위쪽 10줄 = 25%
    const evidence = explainFigurePages([page(), page()], [photo, blank()]);
    expect(evidence.map((item) => item.figure)).toEqual([true, false]);
    expect(evidence[0]?.reasons).toEqual(["ink"]);
  });

  it("모든 쪽 같은 자리의 잉크(머리글, 슬라이드 테두리)는 템플릿으로 뺀다", () => {
    const withHeader = () => {
      const ink = blank();
      ink.ink.fill(1, 0, 400);
      return ink;
    };
    const evidence = explainFigurePages([page(), page(), page(), page()], [withHeader(), withHeader(), withHeader(), withHeader()]);
    expect(evidence.map((item) => item.figure)).toEqual([false, false, false, false]);
  });
});

describe("실제 PDF로 판정", () => {
  it("템플릿이 있는 슬라이드: 다이어그램·사진·작은 다이어그램만 그림 쪽", async () => {
    // 1 제목, 2 글머리표, 3 클래스 다이어그램(글자 80자 이상), 4 코드 블록, 5 사진, 6 작은 다이어그램, 7 글머리표
    const path = fixture("slides-template-7p.pdf");
    expect(detectFigurePages(await pdfjsPageGraphics(path), await pdfjsInkPages(path))).toEqual([false, false, true, false, true, true, false]);
  });

  it("2장 모아 찍은 강의 노트: 테두리 상자·밑줄이 있는 글 쪽은 빼고 다이어그램·표·사진 쪽만 잡는다", async () => {
    // test/fixtures/README.md의 handout-2up-10p 표 참고
    const path = fixture("handout-2up-10p.pdf");
    expect(detectFigurePages(await pdfjsPageGraphics(path), await pdfjsInkPages(path)))
      .toEqual([false, true, false, true, true, false, true, false, true, true]);
  });

  it("글자가 많아 kind가 text인 다이어그램 쪽도 원본 이미지가 필요한 쪽으로 본다", async () => {
    const pages = await extractPages(fixture("slides-template-7p.pdf"));
    expect(pages[2]?.kind).toBe("text");
    expect(pages[2]?.figure).toBe(true);
    expect(pages.filter(needsPageImage).map((item) => item.page)).toEqual([3, 5, 6]);
  });
});
