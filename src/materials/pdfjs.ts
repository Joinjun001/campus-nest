import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import type * as PdfJsModule from "pdfjs-dist/legacy/build/pdf.mjs";

import type { Box, InkPage, PageGraphics } from "./figures.js";

/** 그림 판정용으로 쪽을 그리는 해상도. 낮을수록 빠르다(A4 한 쪽 약 400x580px). */
export const INK_DPI = 50;
/** 이 밝기(0~255)보다 어두운 픽셀을 잉크로 본다. 연한 배경색(강조 상자, 코드 블록 바탕)은 잉크가 아니다. */
export const INK_LUMA = 200;
/** 글자 위치를 지울 때 사방으로 더 지우는 픽셀 수(글자 가장자리 번짐) */
const TEXT_PAD_PX = 1;

/**
 * pdf.js(pdfjs-dist)로 PDF를 다루는 기본 엔진.
 * npm 패키지라 설치 파일(.mcpb) 안에 함께 들어가므로 사용자가 poppler를 따로 설치하지 않아도 된다.
 * 페이지 그리기는 pdf.js가 Node에서 쓰는 @napi-rs/canvas로 한다.
 */

type PdfJs = typeof PdfJsModule;
type PdfDocument = Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;

/** Node에서 pdf.js가 만들어 주는 @napi-rs/canvas 기반 캔버스 */
interface NodeCanvasFactory {
  create(width: number, height: number): {
    canvas: { encode(format: "png"): Promise<Buffer> };
    context: CanvasRenderingContext2D;
  };
}

const require = createRequire(import.meta.url);
let loaded: Promise<{ pdfjs: PdfJs; root: string }> | undefined;

function load(): Promise<{ pdfjs: PdfJs; root: string }> {
  loaded ??= (async () => {
    const root = dirname(require.resolve("pdfjs-dist/package.json"));
    const build = join(root, "legacy", "build");
    return withNodeDetection(async () => {
      const pdfjs = await import(pathToFileURL(join(build, "pdf.mjs")).href) as PdfJs;
      // 워커 모듈도 같은 판단으로 미리 불러와, pdf.js가 나중에 따로 불러오지 않고 이것을 쓰게 한다.
      const worker = await import(pathToFileURL(join(build, "pdf.worker.mjs")).href) as unknown;
      (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
      return { pdfjs, root };
    });
  })();
  return loaded;
}

/**
 * pdf.js는 불러올 때 실행 환경이 Node인지 브라우저인지 판단한다(isNodeJS).
 * `process.versions.electron`이 있고 `process.type`이 "browser"가 아니면 브라우저로 보는데,
 * Claude Desktop은 확장 프로그램을 Electron의 utility 프로세스(process.type === "utility")로 실행하므로 여기에 걸린다.
 * 그러면 브라우저용 코드가 돌아 `document is not defined`로 실패한다.
 * 그래서 pdf.js 모듈을 평가하는 동안에만 process.type을 비우고, 끝나면 원래대로 되돌린다.
 */
export async function withNodeDetection<T>(task: () => Promise<T>): Promise<T> {
  const processType = (process as { type?: unknown }).type;
  const looksLikeBrowser = Boolean(process.versions["electron"]) && Boolean(processType) && processType !== "browser";
  const descriptor = looksLikeBrowser ? Object.getOwnPropertyDescriptor(process, "type") : undefined;
  if (looksLikeBrowser) {
    Object.defineProperty(process, "type", { value: undefined, configurable: true, writable: true, enumerable: true });
  }
  try {
    return await task();
  } finally {
    if (descriptor) Object.defineProperty(process, "type", descriptor);
  }
}

/** PDF를 열어 작업한 뒤 항상 닫는다. 한국어 PDF에 필요한 CMap과 표준 글꼴은 패키지 안의 파일을 쓴다. */
async function withDocument<T>(pdfPath: string, task: (document: PdfDocument) => Promise<T>): Promise<T> {
  const { pdfjs, root } = await load();
  const data = new Uint8Array(await readFile(pdfPath));
  const loadingTask = pdfjs.getDocument({
    data,
    cMapUrl: `${join(root, "cmaps")}/`,
    cMapPacked: true,
    standardFontDataUrl: `${join(root, "standard_fonts")}/`,
    wasmUrl: `${join(root, "wasm")}/`,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    return await task(await loadingTask.promise);
  } finally {
    await loadingTask.destroy();
  }
}

export async function pdfjsPageCount(pdfPath: string): Promise<number> {
  return withDocument(pdfPath, (document) => Promise.resolve(document.numPages));
}

/** 페이지별 원문 텍스트. 줄 끝 표시(hasEOL)를 줄바꿈으로 바꿔 pdftotext와 비슷한 모양으로 만든다. */
export async function pdfjsPageTexts(pdfPath: string): Promise<string[]> {
  return withDocument(pdfPath, async (document) => {
    const texts: string[] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      texts.push(content.items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join(""));
      page.cleanup();
    }
    return texts;
  });
}

type Matrix = [number, number, number, number, number, number];

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function transformBox(m: Matrix, x0: number, y0: number, x1: number, y1: number): Box {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as const) {
    xs.push(m[0] * x + m[2] * y + m[4]);
    ys.push(m[1] * x + m[3] * y + m[5]);
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function toMatrix(value: unknown): Matrix | null {
  if (!value || typeof value !== "object") return null;
  const numbers = Array.from(value as ArrayLike<unknown>);
  return numbers.length === 6 && numbers.every((item) => typeof item === "number" && Number.isFinite(item))
    ? numbers as Matrix
    : null;
}

/**
 * 쪽마다 그려진 도형(채우거나 선을 그은 경로)과 이미지의 위치를 쪽 좌표로 모은다.
 * pdf.js 연산 목록에서 save·restore·transform으로 현재 변환 행렬을 따라가며, 경로의 경계 상자와 이미지의 단위 사각형을 쪽 좌표로 바꾼다.
 * 잘라내기(clip)에만 쓰인 경로는 그려지지 않으므로 뺀다.
 */
export async function pdfjsPageGraphics(pdfPath: string): Promise<PageGraphics[]> {
  const { pdfjs } = await load();
  const ops = pdfjs.OPS;
  const drawOps = new Set<number>([
    ops.stroke, ops.closeStroke, ops.fill, ops.eoFill, ops.fillStroke, ops.eoFillStroke, ops.closeFillStroke, ops.closeEOFillStroke,
  ]);
  const imageOps = new Set<number>([
    ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageXObjectRepeat, ops.paintInlineImageXObjectGroup,
    ops.paintImageMaskXObject, ops.paintImageMaskXObjectGroup, ops.paintImageMaskXObjectRepeat,
  ]);
  return withDocument(pdfPath, async (document) => {
    const result: PageGraphics[] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const [vx0, vy0, vx1, vy1] = page.view as [number, number, number, number];
      const list = await page.getOperatorList();
      const graphics: PageGraphics = { width: Math.abs(vx1 - vx0), height: Math.abs(vy1 - vy0), shapes: [], images: [], texts: [] };
      // 글자 위치: 기준선(f)에서 아래로 0.2배, 위로 0.8배 높이를 글자 상자로 본다. 도형과 같은 쪽 좌표(왼쪽 아래 원점)다.
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item) || item.str.trim() === "") continue;
        const [, , , , e, f] = item.transform as number[];
        const size = Math.max(item.height, 1);
        const x = e! - Math.min(vx0, vx1);
        const y = f! - Math.min(vy0, vy1);
        graphics.texts.push({ x0: x, y0: y - size * 0.2, x1: x + item.width, y1: y + size * 0.8 });
      }
      const stack: Matrix[] = [];
      let ctm: Matrix = [1, 0, 0, 1, -Math.min(vx0, vx1), -Math.min(vy0, vy1)];
      list.fnArray.forEach((fn, index) => {
        const args = list.argsArray[index] as unknown[] | null;
        if (fn === ops.save) {
          stack.push(ctm);
        } else if (fn === ops.restore) {
          ctm = stack.pop() ?? ctm;
        } else if (fn === ops.transform) {
          const m = toMatrix(args);
          if (m) ctm = multiply(ctm, m);
        } else if (fn === ops.paintFormXObjectBegin) {
          stack.push(ctm);
          const m = toMatrix(args?.[0]);
          if (m) ctm = multiply(ctm, m);
        } else if (fn === ops.paintFormXObjectEnd) {
          ctm = stack.pop() ?? ctm;
        } else if (fn === ops.constructPath) {
          if (!drawOps.has(args?.[0] as number)) return;
          const bounds = Array.from((args?.[2] ?? []) as ArrayLike<number>);
          if (bounds.length < 4 || !bounds.slice(0, 4).every(Number.isFinite)) return;
          graphics.shapes.push(transformBox(ctm, bounds[0]!, bounds[1]!, bounds[2]!, bounds[3]!));
        } else if (imageOps.has(fn)) {
          graphics.images.push(transformBox(ctm, 0, 0, 1, 1));
        }
      });
      result.push(graphics);
      page.cleanup();
    }
    return result;
  });
}

/**
 * 쪽마다 "글자를 지우고 남은 잉크" 지도를 만든다. 그림 쪽 판정(figures.ts)에 쓴다.
 *
 * 1. 쪽을 낮은 해상도(INK_DPI)로 흰 바탕에 그린다.
 * 2. pdf.js가 알려 주는 글자 위치(텍스트 항목의 사각형)를 지운다.
 * 3. 남은 픽셀 중 어두운 것(밝기 INK_LUMA 미만)을 잉크로 본다.
 * 벡터 도형이든 이미지든 화면에 그려진 결과로 보므로, PDF가 그림을 어떻게 그렸는지와 상관없이 같은 기준을 쓴다.
 */
export async function pdfjsInkPages(pdfPath: string, dpi = INK_DPI): Promise<InkPage[]> {
  return withDocument(pdfPath, async (document) => {
    const result: InkPage[] = [];
    const factory = document.canvasFactory as NodeCanvasFactory;
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: dpi / 72 });
      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);
      const { canvas, context } = factory.create(width, height);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      await page.render({ canvasContext: context, canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
      const pixels = context.getImageData(0, 0, width, height).data;

      const text = new Uint8Array(width * height);
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item) || item.str.trim() === "") continue;
        const [, , , , e, f] = item.transform as number[];
        const size = Math.max(item.height, 1);
        const [x0, y0] = toViewport(viewport.transform, e!, f! - size * 0.3);
        const [x1, y1] = toViewport(viewport.transform, e! + item.width, f! + size);
        const left = Math.max(0, Math.floor(Math.min(x0, x1)) - TEXT_PAD_PX);
        const right = Math.min(width - 1, Math.ceil(Math.max(x0, x1)) + TEXT_PAD_PX);
        const top = Math.max(0, Math.floor(Math.min(y0, y1)) - TEXT_PAD_PX);
        const bottom = Math.min(height - 1, Math.ceil(Math.max(y0, y1)) + TEXT_PAD_PX);
        for (let y = top; y <= bottom; y += 1) text.fill(1, y * width + left, y * width + right + 1);
      }

      const ink = new Uint8Array(width * height);
      for (let index = 0; index < ink.length; index += 1) {
        if (text[index]) continue;
        const offset = index * 4;
        const luma = 0.299 * pixels[offset]! + 0.587 * pixels[offset + 1]! + 0.114 * pixels[offset + 2]!;
        if (luma < INK_LUMA) ink[index] = 1;
      }
      result.push({ width, height, ink });
      page.cleanup();
    }
    return result;
  });
}

/** PDF 좌표를 화면(캔버스) 좌표로 바꾼다. viewport.transform은 [a, b, c, d, e, f] 행렬이다. */
function toViewport(transform: number[], x: number, y: number): [number, number] {
  const [a, b, c, d, e, f] = transform as [number, number, number, number, number, number];
  return [a * x + c * y + e, b * x + d * y + f];
}

export async function pdfjsRender(pdfPath: string, pageNumber: number, dpi: number): Promise<Buffer> {
  return withDocument(pdfPath, async (document) => {
    const page = await document.getPage(pageNumber);
    const viewport = page.getViewport({ scale: dpi / 72 });
    const factory = document.canvasFactory as NodeCanvasFactory;
    const { canvas, context } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
    // 투명 배경이면 어두운 화면에서 글자가 안 보이므로 흰 바탕을 깐다.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvasContext: context, canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
    const png = await canvas.encode("png");
    page.cleanup();
    return png;
  });
}
