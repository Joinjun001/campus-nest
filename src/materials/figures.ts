/**
 * 그림 쪽 판정.
 *
 * 글자 수만으로는 다이어그램 쪽을 놓친다. UML 슬라이드는 상자 안 클래스 이름·메서드 이름이 텍스트로 뽑혀
 * 80자를 쉽게 넘기 때문이다. 그래서 PDF에 실제로 그려진 도형(벡터 경로)과 이미지를 보고 판정한다.
 *
 * 걸러 내는 것:
 * - 아주 작은 도형·이미지: 글머리 기호, 작은 아이콘
 * - 쪽 대부분을 덮는 도형: 배경
 * - 여러 쪽의 같은 자리에 반복되는 도형·이미지: 머리글 막대, 로고, 바닥줄 같은 템플릿
 *
 * 남은 이미지가 하나라도 있거나, 남은 도형이 MIN_FIGURE_SHAPES개 이상이면 그림 쪽으로 본다.
 * 근거는 docs/STORAGE.md "그림 쪽 판정".
 */

/** 쪽 좌표계(포인트)의 사각형 */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 한 쪽에서 그려진 도형과 이미지의 위치 */
export interface PageGraphics {
  width: number;
  height: number;
  shapes: Box[];
  images: Box[];
}

/** 남은 도형이 이 개수 이상이면 다이어그램으로 본다. 상자 하나(코드 테두리 등)나 밑줄 한두 개는 그림이 아니다. */
export const MIN_FIGURE_SHAPES = 3;
/** 가로·세로 중 긴 변이 쪽 너비의 이 비율보다 작은 도형은 무시한다(글머리 기호). */
export const MIN_SHAPE_SIZE_RATIO = 0.03;
/** 쪽 넓이의 이 비율보다 작은 이미지는 무시한다(작은 로고·아이콘). */
export const MIN_IMAGE_AREA_RATIO = 0.02;
/** 쪽 넓이의 이 비율 이상을 덮는 도형은 배경으로 보고 무시한다. */
export const BACKGROUND_AREA_RATIO = 0.8;
/** 이 쪽수 이상인 자료에서만 반복 템플릿을 찾는다. 쪽이 적으면 우연히 겹친 것과 구분하기 어렵다. */
export const TEMPLATE_MIN_PAGES = 4;
/** 전체 쪽 중 이 비율 이상에 같은 자리로 나오면 템플릿으로 본다. */
export const TEMPLATE_PAGE_RATIO = 0.5;
/** 같은 자리인지 비교할 때 좌표를 반올림하는 단위(포인트) */
const POSITION_GRID = 2;

function area(box: Box): number {
  return Math.max(0, box.x1 - box.x0) * Math.max(0, box.y1 - box.y0);
}

function positionKey(kind: "shape" | "image", box: Box): string {
  const round = (value: number) => Math.round(value / POSITION_GRID);
  return `${kind}:${round(box.x0)},${round(box.y0)},${round(box.x1)},${round(box.y1)}`;
}

function isMeaningfulShape(box: Box, page: PageGraphics): boolean {
  const longest = Math.max(box.x1 - box.x0, box.y1 - box.y0);
  if (longest < page.width * MIN_SHAPE_SIZE_RATIO) return false;
  return area(box) < page.width * page.height * BACKGROUND_AREA_RATIO;
}

function isMeaningfulImage(box: Box, page: PageGraphics): boolean {
  return area(box) >= page.width * page.height * MIN_IMAGE_AREA_RATIO;
}

/** 여러 쪽에서 같은 자리에 반복되는 도형·이미지의 위치 키 */
function templateKeys(pages: PageGraphics[]): Set<string> {
  if (pages.length < TEMPLATE_MIN_PAGES) return new Set();
  const seen = new Map<string, number>();
  for (const page of pages) {
    const keys = new Set([
      ...page.shapes.map((box) => positionKey("shape", box)),
      ...page.images.map((box) => positionKey("image", box)),
    ]);
    for (const key of keys) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const minPages = Math.max(2, Math.ceil(pages.length * TEMPLATE_PAGE_RATIO));
  return new Set([...seen].filter(([, count]) => count >= minPages).map(([key]) => key));
}

/** 판정 근거. 기준값을 조정할 때 본문 없이 숫자만 보려고 쓴다. */
export interface FigureEvidence {
  figure: boolean;
  totalShapes: number;
  totalImages: number;
  templateShapes: number;
  templateImages: number;
  /** 걸러지고 남은 도형·이미지의 크기(쪽 너비·높이 대비 %, 소수점 없이) */
  shapes: { w: number; h: number }[];
  images: { w: number; h: number }[];
}

function relativeSize(box: Box, page: PageGraphics): { w: number; h: number } {
  return { w: Math.round(((box.x1 - box.x0) / page.width) * 100), h: Math.round(((box.y1 - box.y0) / page.height) * 100) };
}

/** 쪽마다 판정 근거를 낸다. 결과는 pages와 같은 순서다. */
export function explainFigurePages(pages: PageGraphics[]): FigureEvidence[] {
  const template = templateKeys(pages);
  return pages.map((page) => {
    const isTemplateImage = (box: Box) => template.has(positionKey("image", box));
    const isTemplateShape = (box: Box) => template.has(positionKey("shape", box));
    const images = page.images.filter((box) => !isTemplateImage(box) && isMeaningfulImage(box, page));
    const shapes = page.shapes.filter((box) => !isTemplateShape(box) && isMeaningfulShape(box, page));
    return {
      figure: images.length > 0 || shapes.length >= MIN_FIGURE_SHAPES,
      totalShapes: page.shapes.length,
      totalImages: page.images.length,
      templateShapes: page.shapes.filter(isTemplateShape).length,
      templateImages: page.images.filter(isTemplateImage).length,
      shapes: shapes.map((box) => relativeSize(box, page)),
      images: images.map((box) => relativeSize(box, page)),
    };
  });
}

/** 쪽마다 그림이 있는지 판정한다. 결과는 pages와 같은 순서다. */
export function detectFigurePages(pages: PageGraphics[]): boolean[] {
  return explainFigurePages(pages).map((evidence) => evidence.figure);
}
