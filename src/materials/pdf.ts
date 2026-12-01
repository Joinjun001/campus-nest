import type { PageKind, PageText } from "../storage/schemas.js";
import { detectFigurePages } from "./figures.js";
import { pdfjsInkPages, pdfjsPageCount, pdfjsPageGraphics, pdfjsPageTexts, pdfjsRender } from "./pdfjs.js";
import { popplerPageCount, popplerPageTexts, popplerRender } from "./poppler.js";

/** 공백을 뺀 글자 수가 이 값 미만이면 그림 위주 페이지로 본다. 근거는 docs/STORAGE.md "그림 위주 페이지 판정". */
export const VISUAL_PAGE_CHAR_THRESHOLD = 80;
export const ALLOWED_DPI = [96, 144, 192] as const;
export type Dpi = (typeof ALLOWED_DPI)[number];

export type PdfEngine = "pdfjs" | "poppler";

/** 기본은 pdf.js. CAMPUS_NEST_PDF_ENGINE=poppler면 설치된 poppler를 쓴다. */
export function defaultPdfEngine(value = process.env["CAMPUS_NEST_PDF_ENGINE"]): PdfEngine {
  return value?.trim().toLowerCase() === "poppler" ? "poppler" : "pdfjs";
}

export async function getPageCount(pdfPath: string, engine = defaultPdfEngine()): Promise<number> {
  return engine === "poppler" ? popplerPageCount(pdfPath) : pdfjsPageCount(pdfPath);
}

export function normalizePageText(raw: string): string {
  return raw.replace(/\0/g, "").normalize("NFC").replace(/[ \t]+$/gm, "").trim();
}

export function countChars(text: string): number {
  return text.replace(/\s+/g, "").length;
}

export function classifyPage(chars: number, threshold = VISUAL_PAGE_CHAR_THRESHOLD): PageKind {
  if (chars === 0) return "empty";
  return chars < threshold ? "visual" : "text";
}

function toPage(page: number, raw: string): PageText {
  const text = normalizePageText(raw);
  const chars = countChars(text);
  return { page, chars, kind: classifyPage(chars), text };
}

/**
 * 쪽마다 그림이 있는지 판정한다. 엔진과 상관없이 pdf.js로 본다(설치 파일에 항상 들어 있다).
 * 판정에 실패해도 자료 받기는 막지 않도록 null을 돌려주고, 그때는 글자 수 기준(kind)만 쓴다.
 */
export async function detectFigures(pdfPath: string): Promise<boolean[] | null> {
  try {
    return detectFigurePages(await pdfjsPageGraphics(pdfPath), await pdfjsInkPages(pdfPath));
  } catch (error) {
    process.stderr.write(`[campus-nest] 그림 쪽 판정 실패: ${error instanceof Error ? error.message : String(error)}\n`);
    return null;
  }
}

/** 페이지별 텍스트를 뽑고, 글자 수(kind)와 도형·이미지(figure)로 그림 쪽을 표시한다. */
export async function extractPages(pdfPath: string, engine = defaultPdfEngine()): Promise<PageText[]> {
  const texts = engine === "poppler" ? await popplerPageTexts(pdfPath) : await pdfjsPageTexts(pdfPath);
  if (texts.length === 0) throw new Error("PDF 페이지 수를 확인하지 못했습니다.");
  const figures = await detectFigures(pdfPath);
  return texts.map((text, index) => {
    const page = toPage(index + 1, text);
    const figure = figures?.[index];
    return figure === undefined ? page : { ...page, figure };
  });
}

/** 설명할 때 원본 쪽 이미지를 함께 보여 줘야 하는 쪽인지. 그림 판정이 없으면 글자 수 기준으로 본다. */
export function needsPageImage(page: PageText): boolean {
  return page.figure === true || page.kind !== "text";
}

/** 로컬 PDF의 한 페이지를 PNG로 그린다. 브라우저가 필요 없다. */
export async function renderPage(pdfPath: string, page: number, dpi: Dpi, engine = defaultPdfEngine()): Promise<Buffer> {
  if (!ALLOWED_DPI.includes(dpi)) throw new Error("지원하지 않는 해상도입니다.");
  const pageCount = await getPageCount(pdfPath, engine);
  if (!Number.isSafeInteger(page) || page < 1 || page > pageCount) {
    throw new Error(`페이지 번호는 1부터 ${pageCount} 사이여야 합니다.`);
  }
  return engine === "poppler" ? popplerRender(pdfPath, page, dpi) : pdfjsRender(pdfPath, page, dpi);
}
