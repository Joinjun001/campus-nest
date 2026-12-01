/**
 * 그림 쪽 판정.
 *
 * 한 가지 신호로는 안 된다.
 * - 글자 수: UML 쪽을 놓친다. 상자 안 클래스 이름·메서드 이름도 글자라 80자를 쉽게 넘는다.
 * - 도형 개수: 너무 많이 잡는다. 제목 밑줄, 강조 상자, 코드 블록 테두리도 도형이다.
 * - 글자를 지운 잉크 면적: 테두리 상자 두 개가 얇은 선 다이어그램만큼 잉크를 남긴다.
 *
 * 선 다이어그램은 LlamaIndex LiteParse의 그림 영역 찾기 방식을 옮겨 왔다(Apache-2.0,
 * https://github.com/run-llama/liteparse 의 src/figure_cluster.rs). 기준값도 그대로 쓴다.
 * 1. 배경(쪽의 95% 이상), 가로줄(두께 2pt 이하·쪽 너비 30% 이상), 아주 작은 도형을 뺀다.
 * 2. 가로·세로 간격이 모두 10pt 이하인 도형끼리 한 덩어리로 묶는다.
 * 3. 덩어리가 일정 크기 이상이고(LiteParse 30pt·1500pt², 여기서는 2장 모아 찍기를 고려해 20pt·1000pt²), 가늘고 길지 않고(긴 변/짧은 변 15 이하),
 *    도형 2개 이상이거나 면적 5000pt² 이상이며, **글자가 덮은 비율이 55% 이하**이면 그림이다.
 *    마지막 조건이 강조 상자·코드 블록(안이 글로 차 있음)과 다이어그램(상자 사이가 빔)을 가른다.
 * Campus Nest에서 더한 것:
 * - 여러 쪽에 같은 자리로 반복되는 도형(머리글, 2장 모아 찍기의 슬라이드 테두리)은 템플릿으로 먼저 뺀다.
 * - 같은 자리에 겹쳐 그린 도형(채우기 + 테두리)은 하나로 센다.
 * - 긴 가로선이라도 다른 도형에 맞닿아 있으면(상자를 잇는 연결선) 구분선으로 빼지 않는다.
 * - 도형 하나짜리 덩어리 안에 글자가 있으면 글 상자(강조 상자, 코드 블록)로 본다. LiteParse의 55% 규칙은
 *   글이 빽빽한 상자만 거르는데, 코드 블록·강조 상자는 줄이 짧고 여백이 있어 약 20%만 덮였다.
 *
 * 사진·스캔은 도형이 아니라서 따로 본다. 템플릿이 아닌 이미지가 쪽 넓이의 2% 이상이거나,
 * 글자를 지우고 템플릿을 뺀 잉크가 쪽의 5% 이상이면(그라데이션 등) 그림 쪽이다.
 * 기준값의 근거는 docs/STORAGE.md "그림 쪽 판정".
 */

/** pages.json에 기록하는 판정 방식 이름. 바뀌면 받아 둔 자료도 처음 읽을 때 다시 판정한다. */
export const FIGURE_METHOD = "cluster+ink-v3";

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
  /** 글자 상자(텍스트 항목마다 하나) */
  texts: Box[];
}

/** 한 쪽의 잉크 지도. ink[y * width + x]가 1이면 글자가 아닌 잉크 픽셀 */
export interface InkPage {
  width: number;
  height: number;
  ink: Uint8Array;
}

// LiteParse figure_cluster.rs의 기준값. 단 최소 크기는 2/3로 줄였다(LiteParse 30pt, 1500pt²):
// LiteParse는 논문 기준인데, 한 쪽에 슬라이드 2장을 모아 찍은 강의 노트는 슬라이드가 절반 크기로 줄어든다.
/** 덩어리의 가로·세로 최소 길이(pt) */
export const FIG_MIN_EXTENT_PT = 20;
/** 덩어리 최소 면적(pt²) */
export const FIG_MIN_AREA_PT2 = 1000;
/** 쪽의 가로·세로 모두 이 비율 이상이면 배경 */
export const FIG_MAX_FRACTION = 0.95;
/** 두 도형의 가로·세로 간격이 모두 이 값 이하면 한 덩어리 */
export const FIG_CLUSTER_GAP_PT = 10;
/** 쪽 너비의 이 비율 이상이고 두께가 HR_MAX_THICKNESS_PT 이하인 가로 선은 구분선(밑줄)으로 뺀다 */
export const HR_MIN_WIDTH_FRACTION = 0.3;
export const HR_MAX_THICKNESS_PT = 2;
/** 긴 변/짧은 변이 이 값보다 크면 가늘고 긴 덩어리(줄)로 보고 뺀다 */
export const FIG_MAX_ASPECT_RATIO = 15;
/** 도형 하나로도 그림이 되는 면적(pt²) */
export const FIG_LARGE_SOLO_AREA = 5000;
/** 덩어리를 글자가 이 비율보다 많이 덮으면 글 배경(강조 상자, 코드 블록)으로 본다 */
export const FIG_MAX_TEXT_COVERAGE = 0.55;
/** 가로선이 다른 도형에 맞닿았다고 보는 거리(pt) */
const TOUCH_TOLERANCE_PT = 2;
/** 겹쳐 그린 도형을 하나로 볼 때 허용하는 변의 어긋남(pt) */
const SAME_BOX_TOLERANCE_PT = 1.5;
/** 가로·세로 모두 이 값(pt)보다 작은 선은 뺀다 */
const TINY_STROKE_PT = 4;

/** 쪽 넓이의 이 비율보다 작은 이미지는 무시한다(작은 로고·아이콘). */
export const MIN_IMAGE_AREA_RATIO = 0.02;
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

// ── 도형 덩어리 (LiteParse) ────────────────────────────────

function width(box: Box): number {
  return box.x1 - box.x0;
}

function height(box: Box): number {
  return box.y1 - box.y0;
}

function keepPrimitive(box: Box, page: PageGraphics): boolean {
  if (width(box) >= page.width * FIG_MAX_FRACTION && height(box) >= page.height * FIG_MAX_FRACTION) return false;
  return !(width(box) < TINY_STROKE_PT && height(box) < TINY_STROKE_PT);
}

function isHorizontalRule(box: Box, page: PageGraphics): boolean {
  return height(box) <= HR_MAX_THICKNESS_PT && width(box) >= page.width * HR_MIN_WIDTH_FRACTION;
}

/** 두 도형이 맞닿아 있는지(연결선 끝이 상자 테두리에 붙는 경우) */
function touches(a: Box, b: Box): boolean {
  const distance = gap(a, b);
  return distance.x <= TOUCH_TOLERANCE_PT && distance.y <= TOUCH_TOLERANCE_PT;
}

/** 모든 변이 SAME_BOX_TOLERANCE_PT 안에 있으면 같은 도형으로 본다 */
function sameBox(a: Box, b: Box): boolean {
  return Math.abs(a.x0 - b.x0) <= SAME_BOX_TOLERANCE_PT && Math.abs(a.y0 - b.y0) <= SAME_BOX_TOLERANCE_PT
    && Math.abs(a.x1 - b.x1) <= SAME_BOX_TOLERANCE_PT && Math.abs(a.y1 - b.y1) <= SAME_BOX_TOLERANCE_PT;
}

function gap(a: Box, b: Box): { x: number; y: number } {
  return { x: Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1), y: Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1) };
}

/** 가까운 도형을 묶은 덩어리의 경계 상자와 도형 수 */
function clusterShapes(boxes: Box[]): { box: Box; members: number }[] {
  const parent = boxes.map((_, index) => index);
  const find = (index: number): number => {
    let current = index;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]!]!;
      current = parent[current]!;
    }
    return current;
  };
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const distance = gap(boxes[i]!, boxes[j]!);
      if (distance.x <= FIG_CLUSTER_GAP_PT && distance.y <= FIG_CLUSTER_GAP_PT) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, { box: Box; members: number }>();
  boxes.forEach((box, index) => {
    const root = find(index);
    const group = groups.get(root);
    if (!group) {
      groups.set(root, { box: { ...box }, members: 1 });
      return;
    }
    group.box = { x0: Math.min(group.box.x0, box.x0), y0: Math.min(group.box.y0, box.y0), x1: Math.max(group.box.x1, box.x1), y1: Math.max(group.box.y1, box.y1) };
    group.members += 1;
  });
  return [...groups.values()];
}

/** 덩어리 영역을 글자 줄이 덮는 비율. 줄마다 글자 상자를 합친 넓이를 더한다(LiteParse와 같은 방식). */
export function textCoverage(cluster: Box, texts: Box[]): number {
  const inside = texts.flatMap((text) => {
    const clipped = { x0: Math.max(text.x0, cluster.x0), y0: Math.max(text.y0, cluster.y0), x1: Math.min(text.x1, cluster.x1), y1: Math.min(text.y1, cluster.y1) };
    return clipped.x1 > clipped.x0 && clipped.y1 > clipped.y0 ? [clipped] : [];
  });
  if (inside.length === 0) return 0;
  const heights = inside.map(height).sort((a, b) => a - b);
  const median = Math.max(heights[Math.floor(heights.length / 2)] ?? 8, 4);
  const lines: { mid: number; box: Box }[] = [];
  for (const text of [...inside].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1))) {
    const mid = (text.y0 + text.y1) / 2;
    const line = lines.at(-1);
    if (line && Math.abs(mid - line.mid) <= median / 2) {
      line.box = { x0: Math.min(line.box.x0, text.x0), y0: Math.min(line.box.y0, text.y0), x1: Math.max(line.box.x1, text.x1), y1: Math.max(line.box.y1, text.y1) };
    } else {
      lines.push({ mid, box: { ...text } });
    }
  }
  return Math.min(1, lines.reduce((sum, line) => sum + area(line.box), 0) / Math.max(area(cluster), 1));
}

/** 그림으로 인정한 덩어리 수와, 글자가 너무 많이 덮어 뺀 덩어리 수 */
function figureClusters(page: PageGraphics, template: Set<string>): { figures: number; textBoxes: number } {
  const candidates = page.shapes.filter((box) => !template.has(positionKey("shape", box)) && keepPrimitive(box, page));
  const boxes: Box[] = [];
  for (const box of candidates) {
    // 긴 가로선은 구분선·밑줄로 빼되, 다른 도형에 맞닿은 선(다이어그램의 연결선)은 남긴다.
    if (isHorizontalRule(box, page) && !candidates.some((other) => other !== box && !isHorizontalRule(other, page) && touches(box, other))) continue;
    // 같은 자리에 겹쳐 그린 채우기·테두리는 하나로 센다(테두리 두께만큼 어긋날 수 있다).
    if (boxes.some((other) => sameBox(other, box))) continue;
    boxes.push(box);
  }
  let figures = 0;
  let textBoxes = 0;
  for (const { box, members } of clusterShapes(boxes)) {
    const w = width(box);
    const h = height(box);
    if (w < FIG_MIN_EXTENT_PT || h < FIG_MIN_EXTENT_PT || area(box) < FIG_MIN_AREA_PT2) continue;
    if (w >= page.width * FIG_MAX_FRACTION && h >= page.height * FIG_MAX_FRACTION) continue;
    if (Math.max(w, h) / Math.max(Math.min(w, h), 1) > FIG_MAX_ASPECT_RATIO) continue;
    if (members < 2 && area(box) < FIG_LARGE_SOLO_AREA) continue;
    const coverage = textCoverage(box, page.texts);
    if (coverage > FIG_MAX_TEXT_COVERAGE || (members < 2 && coverage > 0)) {
      textBoxes += 1;
      continue;
    }
    figures += 1;
  }
  return { figures, textBoxes };
}

// ── 판정 ──────────────────────────────────────────────

/** 판정 근거. 기준값을 조정할 때 본문 없이 숫자만 보려고 쓴다. */
export interface FigureEvidence {
  figure: boolean;
  /** 왜 그림 쪽인지: diagram(도형 덩어리), image(큰 이미지), ink(사진·그라데이션 면적) */
  reasons: ("diagram" | "image" | "ink")[];
  /** 그림으로 인정한 도형 덩어리 수 */
  diagrams: number;
  /** 글 상자로 보고 뺀 덩어리 수(글자가 55% 넘게 덮었거나, 도형 하나 안에 글자가 있음) */
  textBoxes: number;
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
    const { figures, textBoxes } = figureClusters(page, template);
    const images = page.images.filter((box) => !template.has(positionKey("image", box)) && isMeaningfulImage(box, page)).length;
    const ratio = ratios[index] ?? 0;
    const reasons: FigureEvidence["reasons"] = [];
    if (figures > 0) reasons.push("diagram");
    if (images > 0) reasons.push("image");
    if (ratio >= FIGURE_INK_RATIO) reasons.push("ink");
    return { figure: reasons.length > 0, reasons, diagrams: figures, textBoxes, images, inkPercent: Math.round(ratio * 1000) / 10 };
  });
}

/** 쪽마다 그림이 있는지 판정한다. 결과는 쪽 순서다. */
export function detectFigurePages(graphics: PageGraphics[], inks: InkPage[]): boolean[] {
  return explainFigurePages(graphics, inks).map((evidence) => evidence.figure);
}
