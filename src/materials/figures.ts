/**
 * 그림 쪽 판정.
 *
 * 한 가지 신호로는 안 된다.
 * - 글자 수: UML 쪽을 놓친다. 상자 안 클래스 이름·메서드 이름도 글자라 80자를 쉽게 넘는다.
 * - 도형 개수: 너무 많이 잡는다. 제목 밑줄, 강조 상자, 코드 블록 테두리, 표 테두리도 도형이다.
 * - 글자를 지운 잉크 면적: 사진·스캔은 확실히 잡지만, 테두리 상자 두 개가 얇은 선 다이어그램만큼 잉크를 남긴다.
 *
 * 그래서 두 가지를 함께 본다.
 * 1. 사진·스캔·그라데이션: 글자를 지우고 템플릿을 뺀 잉크가 쪽의 FIGURE_INK_RATIO 이상이면 그림 쪽.
 *    벡터든 이미지든 화면에 그려진 결과로 보므로 PDF가 어떻게 그렸는지와 상관없다(pdfjs.ts의 pdfjsInkPages).
 * 2. 선 다이어그램: 템플릿·작은 도형(글머리 기호)·배경을 빼고, **쪽 너비의 WIDE_SHAPE_RATIO 이상인 넓은 도형도 뺀 뒤**
 *    남은 도형이 MIN_FIGURE_SHAPES개 이상이면 그림 쪽. 넓은 도형은 글을 감싸는 상자(강조, 코드 블록)나 제목 밑줄이고,
 *    다이어그램의 상자·연결선은 그보다 좁다(pdfjs.ts의 pdfjsPageGraphics).
 *    템플릿이 아닌 이미지가 쪽의 MIN_IMAGE_AREA_RATIO 이상이어도 그림 쪽이다.
 * 표는 칸을 나누는 짧은 선이 많아 그림 쪽으로 잡힌다. 텍스트로 뽑으면 칸 구조가 사라지므로 원본 쪽을 보여 주는 편이 낫다.
 * 기준값의 근거는 docs/STORAGE.md "그림 쪽 판정".
 */

/** pages.json에 기록하는 판정 방식 이름. 바뀌면 받아 둔 자료도 처음 읽을 때 다시 판정한다. */
export const FIGURE_METHOD = "shapes+ink-v2";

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

/** 한 쪽의 잉크 지도. ink[y * width + x]가 1이면 글자가 아닌 잉크 픽셀 */
export interface InkPage {
  width: number;
  height: number;
  ink: Uint8Array;
}

/** 넓은 도형을 뺀 뒤 남은 도형이 이 개수 이상이면 다이어그램으로 본다. */
export const MIN_FIGURE_SHAPES = 3;
/** 가로·세로 중 긴 변이 쪽 너비의 이 비율보다 작은 도형은 무시한다(글머리 기호). */
export const MIN_SHAPE_SIZE_RATIO = 0.03;
/** 너비가 쪽 너비의 이 비율 이상인 도형은 글 상자·밑줄로 보고 무시한다. */
export const WIDE_SHAPE_RATIO = 0.45;
/** 쪽 넓이의 이 비율보다 작은 이미지는 무시한다(작은 로고·아이콘). */
export const MIN_IMAGE_AREA_RATIO = 0.02;
/** 쪽 넓이의 이 비율 이상을 덮는 도형은 배경으로 보고 무시한다. */
export const BACKGROUND_AREA_RATIO = 0.8;
/** 템플릿을 뺀 잉크 칸이 쪽 전체 칸의 이 비율 이상이면 그림 쪽(사진·스캔) */
export const FIGURE_INK_RATIO = 0.05;
/** 잉크를 세는 칸의 한 변(픽셀). 50DPI에서 4px은 약 2mm */
export const CELL_PX = 4;
/** 이 쪽수 이상인 자료에서만 반복 템플릿을 찾는다. 쪽이 적으면 우연히 겹친 것과 구분하기 어렵다. */
export const TEMPLATE_MIN_PAGES = 4;
/** 전체 쪽 중 이 비율 이상에 같은 자리로 나오면 템플릿으로 본다. */
export const TEMPLATE_PAGE_RATIO = 0.5;
/** 같은 자리인지 비교할 때 좌표를 반올림하는 단위(포인트) */
const POSITION_GRID = 2;

// ── 도형 ──────────────────────────────────────────────

function area(box: Box): number {
  return Math.max(0, box.x1 - box.x0) * Math.max(0, box.y1 - box.y0);
}

function positionKey(kind: "shape" | "image", box: Box): string {
  const round = (value: number) => Math.round(value / POSITION_GRID);
  return `${kind}:${round(box.x0)},${round(box.y0)},${round(box.x1)},${round(box.y1)}`;
}

function isDiagramShape(box: Box, page: PageGraphics): boolean {
  const width = box.x1 - box.x0;
  const longest = Math.max(width, box.y1 - box.y0);
  if (longest < page.width * MIN_SHAPE_SIZE_RATIO) return false;
  if (width >= page.width * WIDE_SHAPE_RATIO) return false;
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

// ── 잉크 ──────────────────────────────────────────────

interface CellGrid {
  columns: number;
  rows: number;
  cells: Uint8Array;
}

function toCells(page: InkPage): CellGrid {
  const columns = Math.ceil(page.width / CELL_PX);
  const rows = Math.ceil(page.height / CELL_PX);
  const cells = new Uint8Array(columns * rows);
  for (let y = 0; y < page.height; y += 1) {
    const row = Math.floor(y / CELL_PX) * columns;
    for (let x = 0; x < page.width; x += 1) {
      if (page.ink[y * page.width + x]) cells[row + Math.floor(x / CELL_PX)] = 1;
    }
  }
  return { columns, rows, cells };
}

/** 같은 크기의 쪽끼리 반복되는 잉크 칸을 찾고, 위치가 조금 어긋나도 걸리도록 한 칸씩 넓힌다. */
function templateCells(grids: CellGrid[]): Map<string, Uint8Array> {
  const groups = new Map<string, CellGrid[]>();
  for (const grid of grids) {
    const key = `${grid.columns}x${grid.rows}`;
    groups.set(key, [...(groups.get(key) ?? []), grid]);
  }
  const result = new Map<string, Uint8Array>();
  for (const [key, group] of groups) {
    const first = group[0]!;
    const template = new Uint8Array(first.cells.length);
    if (group.length >= TEMPLATE_MIN_PAGES) {
      const counts = new Uint16Array(first.cells.length);
      for (const grid of group) grid.cells.forEach((value, index) => { if (value) counts[index]! += 1; });
      const minPages = Math.max(2, Math.ceil(group.length * TEMPLATE_PAGE_RATIO));
      for (let row = 0; row < first.rows; row += 1) {
        for (let column = 0; column < first.columns; column += 1) {
          if (counts[row * first.columns + column]! < minPages) continue;
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const r = row + dy;
              const c = column + dx;
              if (r >= 0 && r < first.rows && c >= 0 && c < first.columns) template[r * first.columns + c] = 1;
            }
          }
        }
      }
    }
    result.set(key, template);
  }
  return result;
}

function inkRatios(pages: InkPage[]): number[] {
  const grids = pages.map(toCells);
  const templates = templateCells(grids);
  return grids.map((grid) => {
    const template = templates.get(`${grid.columns}x${grid.rows}`)!;
    let figureInk = 0;
    grid.cells.forEach((value, index) => { if (value && !template[index]) figureInk += 1; });
    return figureInk / grid.cells.length;
  });
}

// ── 판정 ──────────────────────────────────────────────

/** 판정 근거. 기준값을 조정할 때 본문 없이 숫자만 보려고 쓴다. */
export interface FigureEvidence {
  figure: boolean;
  /** 왜 그림 쪽인지: shapes(다이어그램), image(큰 이미지), ink(사진·스캔 면적) */
  reasons: ("shapes" | "image" | "ink")[];
  /** 템플릿·작은 도형·넓은 도형을 뺀 다이어그램 도형 수 */
  diagramShapes: number;
  /** 넓어서 뺀 도형 수(글 상자·밑줄) */
  wideShapes: number;
  /** 템플릿이 아닌 큰 이미지 수 */
  images: number;
  /** 글자를 지우고 템플릿을 뺀 잉크 칸 비율(%) */
  inkPercent: number;
}

/** 쪽마다 판정 근거를 낸다. 두 입력은 같은 PDF의 같은 쪽 순서여야 한다. */
export function explainFigurePages(graphics: PageGraphics[], inks: InkPage[]): FigureEvidence[] {
  const template = templateKeys(graphics);
  const ratios = inkRatios(inks);
  return graphics.map((page, index) => {
    const shapes = page.shapes.filter((box) => !template.has(positionKey("shape", box)));
    const diagramShapes = shapes.filter((box) => isDiagramShape(box, page)).length;
    const wideShapes = shapes.filter((box) => box.x1 - box.x0 >= page.width * WIDE_SHAPE_RATIO
      && area(box) < page.width * page.height * BACKGROUND_AREA_RATIO).length;
    const images = page.images.filter((box) => !template.has(positionKey("image", box)) && isMeaningfulImage(box, page)).length;
    const ratio = ratios[index] ?? 0;
    const reasons: FigureEvidence["reasons"] = [];
    if (diagramShapes >= MIN_FIGURE_SHAPES) reasons.push("shapes");
    if (images > 0) reasons.push("image");
    if (ratio >= FIGURE_INK_RATIO) reasons.push("ink");
    return {
      figure: reasons.length > 0,
      reasons,
      diagramShapes,
      wideShapes,
      images,
      inkPercent: Math.round(ratio * 1000) / 10,
    };
  });
}

/** 쪽마다 그림이 있는지 판정한다. 결과는 쪽 순서다. */
export function detectFigurePages(graphics: PageGraphics[], inks: InkPage[]): boolean[] {
  return explainFigurePages(graphics, inks).map((evidence) => evidence.figure);
}
