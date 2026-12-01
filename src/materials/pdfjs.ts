import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import type * as PdfJsModule from "pdfjs-dist/legacy/build/pdf.mjs";

import type { Box, PageGraphics } from "./figures.js";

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
      const graphics: PageGraphics = { width: Math.abs(vx1 - vx0), height: Math.abs(vy1 - vy0), shapes: [], images: [] };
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
