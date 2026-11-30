import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const TOOL_TIMEOUT_MS = 60_000;

/**
 * poppler(pdfinfo·pdftotext·pdftocairo)로 PDF를 다루는 예비 엔진.
 * 기본 엔진은 pdf.js이고, 이 엔진은 CAMPUS_NEST_PDF_ENGINE=poppler일 때와 감사에서 비교할 때만 쓴다.
 */
export async function popplerPageCount(pdfPath: string): Promise<number> {
  const { stdout } = await execFileAsync("pdfinfo", [pdfPath], { timeout: TOOL_TIMEOUT_MS, encoding: "utf8" });
  const count = Number.parseInt(/^Pages:\s+(\d+)$/m.exec(stdout)?.[1] ?? "", 10);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("PDF 페이지 수를 확인하지 못했습니다.");
  return count;
}

async function pdftotext(pdfPath: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    "pdftotext",
    ["-enc", "UTF-8", ...args, pdfPath, "-"],
    { timeout: TOOL_TIMEOUT_MS, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  return stdout;
}

/**
 * 페이지별 원문 텍스트. pdftotext는 페이지 사이에 \f를 넣으므로 한 번에 뽑아 나누고,
 * 나눈 개수가 실제 페이지 수와 다르면 페이지마다 따로 뽑는다.
 */
export async function popplerPageTexts(pdfPath: string): Promise<string[]> {
  const pageCount = await popplerPageCount(pdfPath);
  const chunks = (await pdftotext(pdfPath, [])).split("\f");
  // 마지막 페이지 뒤에도 \f가 붙어 빈 조각이 하나 더 생긴다.
  if (chunks.length === pageCount + 1 && chunks[pageCount]?.trim() === "") chunks.pop();
  if (chunks.length === pageCount) return chunks;
  const texts: string[] = [];
  for (let page = 1; page <= pageCount; page += 1) {
    texts.push(await pdftotext(pdfPath, ["-f", String(page), "-l", String(page)]));
  }
  return texts;
}

export async function popplerRender(pdfPath: string, page: number, dpi: number): Promise<Buffer> {
  const temporaryDir = await mkdtemp(join(tmpdir(), "campus-nest-page-"));
  try {
    const prefix = join(temporaryDir, "page");
    await execFileAsync("pdftocairo", [
      "-png", "-singlefile", "-f", String(page), "-l", String(page), "-r", String(dpi), pdfPath, prefix,
    ], { timeout: TOOL_TIMEOUT_MS });
    return await readFile(`${prefix}.png`);
  } finally {
    await rm(temporaryDir, { recursive: true, force: true });
  }
}
