import type { PageKind } from "../storage/schemas.js";

/**
 * 로컬 모드 감사 보고서용 비식별 요약 함수.
 * 보고서에는 값이 아니라 필드 이름, 개수, 있음/없음만 남긴다.
 */

const FreshnessKeyPattern = /updated|modified|created|revision|version|size|bytes|hash|etag|checksum|md5|sha/i;
const MaxKeyDepth = 2;

/** 원본 항목들에 나타난 필드 경로(값 없이)를 모은다. 중첩 객체는 두 단계까지 `a.b` 형태로 적는다. */
export function collectKeyPaths(items: readonly Record<string, unknown>[]): string[] {
  const paths = new Set<string>();
  const walk = (value: unknown, prefix: string, depth: number) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return;
    for (const [key, child] of Object.entries(value)) {
      const path = prefix ? `${prefix}.${key}` : key;
      paths.add(path);
      if (depth + 1 < MaxKeyDepth) walk(child, path, depth + 1);
    }
  };
  for (const item of items) walk(item, "", 0);
  return [...paths].sort();
}

/** 캐시 갱신 판단에 쓸 수 있어 보이는 필드 이름 */
export function freshnessCandidates(keyPaths: readonly string[]): string[] {
  return keyPaths.filter((path) => FreshnessKeyPattern.test(path.split(".").at(-1) ?? ""));
}

export interface HeaderPresence {
  lastModified: boolean;
  etag: boolean;
  contentLength: boolean;
  cacheControl: boolean;
}

export function headerPresence(headers: Record<string, string>): HeaderPresence {
  const keys = new Set(Object.keys(headers).map((key) => key.toLowerCase()));
  return {
    lastModified: keys.has("last-modified"),
    etag: keys.has("etag"),
    contentLength: keys.has("content-length"),
    cacheControl: keys.has("cache-control"),
  };
}

export function kindDistribution(kinds: readonly PageKind[]): Record<PageKind, number> {
  const result: Record<PageKind, number> = { text: 0, visual: 0, empty: 0 };
  for (const kind of kinds) result[kind] += 1;
  return result;
}

/**
 * 그림 쪽 판정(figure)과 글자 수 판정(kind)을 함께 센다. 값은 개수만 남긴다.
 * textFigure는 글자가 많아 kind가 text인데 도형·이미지로 그림 쪽이 된 쪽 수다(예전 방식이 놓치던 쪽).
 */
export function figureDistribution(pages: readonly { kind: PageKind; figure?: boolean | undefined }[]): Record<string, number> {
  return {
    figure: pages.filter((page) => page.figure === true).length,
    textFigure: pages.filter((page) => page.figure === true && page.kind === "text").length,
    visualWithoutFigure: pages.filter((page) => page.figure === false && page.kind !== "text").length,
    unknown: pages.filter((page) => page.figure === undefined).length,
  };
}

/** 크기는 정확한 값 대신 구간으로만 남긴다. */
export function sizeBucket(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return "<1MB";
  if (mb < 5) return "1-5MB";
  if (mb < 20) return "5-20MB";
  return ">=20MB";
}

/** 글자 수 분포. 판정 기준(80자)을 조정할 때 참고한다. */
export function charHistogram(chars: readonly number[]): Record<string, number> {
  const buckets: [string, (value: number) => boolean][] = [
    ["0", (value) => value === 0],
    ["1-39", (value) => value >= 1 && value < 40],
    ["40-79", (value) => value >= 40 && value < 80],
    ["80-199", (value) => value >= 80 && value < 200],
    ["200+", (value) => value >= 200],
  ];
  return Object.fromEntries(buckets.map(([label, test]) => [label, chars.filter(test).length]));
}

export interface ErrorSummary {
  stage: string;
  name: string;
  code?: string;
  status?: number;
  hint?: string;
}

/**
 * 오류를 비식별 요약으로 바꾼다. 원문 메시지에는 URL·자료 제목이 섞일 수 있으므로 남기지 않고,
 * 단계·오류 종류·시스템 오류 코드·상태 코드·정해진 힌트 문자열만 남긴다.
 */
export function summarizeError(error: unknown, fallbackStage: string): ErrorSummary {
  let stage = fallbackStage;
  let current: unknown = error;
  if (isRecord(current) && current["name"] === "LtiStageError" && typeof current["stage"] === "string") {
    stage = `${fallbackStage}.${current["stage"]}`;
    current = current["cause"];
  }
  const record = isRecord(current) ? current : {};
  const summary: ErrorSummary = { stage, name: current instanceof Error ? current.name : "UnknownError" };
  if (typeof record["code"] === "string" && /^[A-Z_]{2,32}$/.test(record["code"])) summary.code = record["code"];
  if (typeof record["status"] === "number") summary.status = record["status"];
  const message = current instanceof Error ? current.message : "";
  const hint = messageHint(message, record);
  if (hint) summary.hint = hint;
  return summary;
}

function messageHint(message: string, record: Record<string, unknown>): string | undefined {
  if (record["code"] === "ENOENT" && typeof record["path"] === "string") {
    const tool = record["path"].split("/").at(-1) ?? "";
    if (/^(pdfinfo|pdftotext|pdftocairo)$/.test(tool)) return `${tool} 실행 파일 없음`;
  }
  if (message.includes("locator.click")) return "자료 제목 클릭 실패";
  if (message.includes("waitForResponse")) return "응답 대기 시간 초과";
  if (message.includes("page.goto")) return "LTI 페이지 이동 실패";
  if (message.startsWith("PDF 응답을")) return "클릭 후 PDF 응답 없음";
  if (message.includes("PDF 페이지 수")) return "PDF 페이지 수 확인 실패";
  if (message.includes("Executable doesn't exist") || message.includes("browserType.launch")) return "브라우저 실행 실패";
  if (/\.node\b|dlopen|code signature|not valid for use in process|@napi-rs\/canvas/i.test(message)) return "이미지 그리기 모듈(@napi-rs/canvas)을 불러오지 못함";
  if (/pdfjs|pdf\.mjs|pdf\.worker/i.test(message)) return "pdf.js 로드 실패";
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * 자료 종류 값(content_type, 파일 확장자)은 시스템이 정한 짧은 분류값이라 그대로 남겨도 식별 정보가 아니다.
 * 다만 혹시 모를 긴 문자열이나 제목이 섞이지 않도록 짧은 영문 분류 형태만 남기고 나머지는 "기타"로 묶는다.
 */
export function typeLabel(value: string | null | undefined): string {
  if (!value) return "없음";
  const normalized = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9/._+-]{0,39}$/.test(normalized) ? normalized : "기타";
}

export function fileExtension(fileName: string | null | undefined): string {
  if (!fileName) return "없음";
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(fileName.trim());
  return match ? match[1]!.toLowerCase() : "없음";
}

export function countBy<T>(items: readonly T[], key: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const label = key(item);
    counts[label] = (counts[label] ?? 0) + 1;
  }
  return counts;
}

/** 강의자료실 자료 중 PDF로 보이는 것을 먼저 고른다. 없으면 첫 자료. */
export function looksLikePdf(item: { contentType: string | null; fileName: string | null }): boolean {
  return typeLabel(item.contentType).includes("pdf") || fileExtension(item.fileName) === "pdf";
}

export function pickSample<T extends { contentType: string | null; fileName: string | null }>(items: readonly T[]): T | undefined {
  return items.find(looksLikePdf) ?? items[0];
}

export interface EngineComparison {
  pages: number;
  /** pdf.js와 poppler가 같은 쪽 종류(text/visual/empty)로 판정한 쪽 수 */
  kindAgree: number;
  /** pdf.js 글자 수 ÷ poppler 글자 수 (전체 합 기준, 소수 둘째 자리) */
  charRatio: number | null;
  /** 공백을 뺀 두 글자 묶음(bigram) 겹침 정도의 쪽별 평균, 0~1 */
  similarity: number;
  /** 유사도가 0.9 미만인 쪽 수 */
  lowSimilarityPages: number;
}

/** 두 엔진이 뽑은 쪽별 텍스트를 내용 없이 수치로만 비교한다. */
export function compareEngineTexts(
  primary: readonly { chars: number; kind: string; text: string }[],
  reference: readonly { chars: number; kind: string; text: string }[],
): EngineComparison {
  const pages = Math.min(primary.length, reference.length);
  let kindAgree = 0;
  let similaritySum = 0;
  let lowSimilarityPages = 0;
  let primaryChars = 0;
  let referenceChars = 0;
  for (let index = 0; index < pages; index += 1) {
    const left = primary[index]!;
    const right = reference[index]!;
    if (left.kind === right.kind) kindAgree += 1;
    primaryChars += left.chars;
    referenceChars += right.chars;
    const score = bigramSimilarity(left.text, right.text);
    similaritySum += score;
    if (score < 0.9) lowSimilarityPages += 1;
  }
  return {
    pages,
    kindAgree,
    charRatio: referenceChars > 0 ? Math.round((primaryChars / referenceChars) * 100) / 100 : null,
    similarity: pages > 0 ? Math.round((similaritySum / pages) * 1000) / 1000 : 1,
    lowSimilarityPages,
  };
}

export function bigramSimilarity(left: string, right: string): number {
  const a = bigrams(left);
  const b = bigrams(right);
  if (a.size === 0 && b.size === 0) return 1;
  let overlap = 0;
  let total = 0;
  for (const [key, count] of a) {
    overlap += Math.min(count, b.get(key) ?? 0);
    total += count;
  }
  for (const count of b.values()) total += count;
  return total === 0 ? 1 : (2 * overlap) / total;
}

function bigrams(text: string): Map<string, number> {
  const chars = [...text.replace(/\s+/g, "").normalize("NFC")];
  const counts = new Map<string, number>();
  for (let index = 0; index < chars.length - 1; index += 1) {
    const key = chars[index]! + chars[index + 1]!;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (chars.length === 1) counts.set(chars[0]!, 1);
  return counts;
}

/**
 * URL을 값 없이 모양만 남긴다. 숫자 덩어리는 :id, 쿼리는 키 이름만(값 없음), 확장자는 유지한다.
 * 예: https://host/learningx/lti/items/123/view?token=..&type=movie → host/learningx/lti/items/:id/view?token&type
 */
export function urlSignature(value: unknown): string {
  if (typeof value !== "string") return "(없음)";
  try {
    const url = new URL(value);
    const path = url.pathname.replace(/[0-9a-f]{16,}/gi, ":hash").replace(/\d+/g, ":id");
    const keys = [...new Set(url.searchParams.keys())].sort();
    return `${url.hostname}${path}${keys.length > 0 ? `?${keys.join("&")}` : ""}`;
  } catch {
    return "(잘못된 URL)";
  }
}

/** 제목을 남기지 않고 특징만 뽑는다. 동영상·문서 구분 신호를 찾는 감사용. */
export function titleFeatures(title: unknown): string[] {
  if (typeof title !== "string") return [];
  const lower = title.toLowerCase();
  const checks: [string, RegExp][] = [
    ["확장자 .pdf", /\.pdf\b/],
    ["확장자 .ppt/.pptx", /\.pptx?\b/],
    ["확장자 동영상(.mp4 등)", /\.(mp4|mov|m4v|webm)\b/],
    ["'동영상' 또는 '영상'", /영상/],
    ["'video'·'vod'", /\b(video|vod)\b/],
    ["'녹화'·'녹음'", /녹화|녹음/],
    ["'강의'", /강의/],
    ["'자료'·'슬라이드'·'교안'", /자료|슬라이드|교안/],
    ["'ppt'·'pdf'(확장자 아님)", /(?<!\.)\b(ppt|pdf)\b/],
    ["'lecture'·'lec'", /\blec(ture)?\b/],
    ["'note'·'chapter'·'ch'", /\b(note|chapter|ch)\s*\d*/],
    ["대괄호 머리말 [..]", /^\s*\[/],
    ["분:초 길이 표기", /\d{1,2}:\d{2}/],
  ];
  return checks.filter(([, pattern]) => pattern.test(lower)).map(([name]) => name);
}
