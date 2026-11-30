import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import type * as PdfJsModule from "pdfjs-dist/legacy/build/pdf.mjs";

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
