import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";

import {
  charHistogram,
  collectKeyPaths,
  compareEngineTexts,
  countBy,
  fileExtension,
  freshnessCandidates,
  headerPresence,
  figureDistribution,
  kindDistribution,
  pickSample,
  sizeBucket,
  summarizeError,
  typeLabel,
  type EngineComparison,
  type ErrorSummary,
  type HeaderPresence,
} from "../src/audit/local-mode.js";
import { CanvasClient } from "../src/canvas/client.js";
import { loadConfig } from "../src/config.js";
import { toListingItem } from "../src/learning/local.js";
import { LazyBrowserManager, LtiResourceFetcher, type LtiResource } from "../src/learning/lti.js";
import { extractPages, renderPage } from "../src/materials/pdf.js";
import { MaterialStore } from "../src/storage/store.js";

/**
 * 로컬 모드 실제 동작 감사.
 *
 * 사용자 컴퓨터에서 실제 HY-ON으로 로컬 모드 흐름(목록 → PDF 받기 → 쪽별 추출 → 페이지 렌더링)을 한 번 돌려 보고,
 * 캐시 갱신 기준과 그림 페이지 판정 기준을 정하는 데 필요한 정보만 남긴다.
 *
 * 보고서에는 과목명·자료 제목·ID·URL·본문을 남기지 않는다. 필드 이름, 개수, 있음/없음, 구간만 남긴다.
 * 받은 PDF는 임시 폴더에서 처리한 뒤 지운다.
 */

interface DownloadCheck {
  location: LtiResource["location"];
  ok: boolean;
  sampleType?: string;
  sampleExtension?: string;
  error?: ErrorSummary;
  sizeBucket?: string;
  headers?: HeaderPresence;
  pageCount?: number;
  kinds?: Record<string, number>;
  figures?: Record<string, number>;
  charHistogram?: Record<string, number>;
  downloadMs?: number;
  extractMs?: number;
  renderMs?: number;
  /** 같은 PDF를 poppler로도 뽑아 비교한 결과 (poppler가 있을 때만) */
  popplerComparison?: EngineComparison;
  popplerExtractMs?: number;
  popplerRenderMs?: number;
}

interface CourseReport {
  course: string;
  listOk: boolean;
  listError?: ErrorSummary;
  listMs?: number;
  counts?: { courseResource: number; moduleItem: number };
  keyPaths?: { courseResource: string[]; moduleItem: string[] };
  freshnessCandidates?: { courseResource: string[]; moduleItem: string[] };
  courseResourceTypes?: Record<string, number>;
  courseResourceExtensions?: Record<string, number>;
  downloads: DownloadCheck[];
}

const execFileAsync = promisify(execFile);
const config = loadConfig();
const maxCourses = config.auditMaxCourses;
const client = new CanvasClient({ baseUrl: config.canvasBaseUrl, accessToken: config.canvasAccessToken, timeoutMs: config.requestTimeoutMs });
const browsers = new LazyBrowserManager(60_000);
const fetcher = new LtiResourceFetcher(client, config.canvasBaseUrl, browsers, config.auditMaxPages);
const popplerAvailable = await preflight();
const workDir = await mkdtemp(join(tmpdir(), "campus-nest-audit-"));
const store = new MaterialStore(workDir);

try {
  const courses = await client.getAllPages<Record<string, unknown>>("/api/v1/courses", { enrollment_state: "active" }, config.auditMaxPages);
  const courseIds = courses.items
    .map((item) => (typeof item["id"] === "number" || typeof item["id"] === "string" ? String(item["id"]) : null))
    .filter((id): id is string => id !== null && /^\d+$/.test(id))
    .slice(0, maxCourses);

  const reports: CourseReport[] = [];
  for (const [index, courseId] of courseIds.entries()) {
    const label = `과목 ${index + 1}`;
    process.stderr.write(`[audit] ${label}: 목록 조회 중\n`);
    const report: CourseReport = { course: label, listOk: false, downloads: [] };
    reports.push(report);

    let resources: LtiResource[];
    const listStart = performance.now();
    try {
      resources = await fetcher.listResources(courseId);
      report.listOk = true;
      report.listMs = Math.round(performance.now() - listStart);
    } catch (error) {
      report.listError = summarizeError(error, "list");
      continue;
    }

    const byLocation = {
      courseResource: resources.filter((item) => item.location === "course_resource"),
      moduleItem: resources.filter((item) => item.location === "module_item"),
    };
    report.counts = { courseResource: byLocation.courseResource.length, moduleItem: byLocation.moduleItem.length };
    const courseKeys = collectKeyPaths(byLocation.courseResource.map((item) => item.raw));
    const moduleKeys = collectKeyPaths(byLocation.moduleItem.map((item) => item.raw));
    report.keyPaths = { courseResource: courseKeys, moduleItem: moduleKeys };
    report.freshnessCandidates = { courseResource: freshnessCandidates(courseKeys), moduleItem: freshnessCandidates(moduleKeys) };

    report.courseResourceTypes = countBy(byLocation.courseResource, (item) => typeLabel(item.contentType));
    report.courseResourceExtensions = countBy(byLocation.courseResource, (item) => fileExtension(item.fileName));

    // 출처마다 하나씩만 받아 본다. 강의자료실은 PDF로 보이는 자료를 먼저 고른다.
    for (const sample of [pickSample(byLocation.courseResource), byLocation.moduleItem[0]]) {
      if (!sample) continue;
      process.stderr.write(`[audit] ${label}: ${sample.location} 자료 1개 받는 중\n`);
      report.downloads.push(await checkDownload(courseId, sample));
    }
  }

  const output = {
    generatedAt: new Date().toISOString(),
    canvasHost: "redacted",
    coursesChecked: reports.length,
    courses: reports,
  };
  await mkdir(config.reportsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = join(config.reportsDir, `local-mode-audit-${stamp}.json`);
  await writeFile(jsonPath, `${JSON.stringify(output, null, 2)}\n`, { mode: 0o600 });
  process.stdout.write(`${renderSummary(reports)}\n보고서: ${jsonPath}\n`);
} finally {
  await browsers.close();
  await rm(workDir, { recursive: true, force: true });
}

async function checkDownload(courseId: string, resource: LtiResource): Promise<DownloadCheck> {
  const check: DownloadCheck = {
    location: resource.location,
    ok: false,
    sampleType: typeLabel(resource.contentType),
    sampleExtension: fileExtension(resource.fileName),
  };
  let step = "download";
  try {
    const downloadStart = performance.now();
    const pdf = await fetcher.downloadPdf(courseId, resource.resourceLocator);
    check.downloadMs = Math.round(performance.now() - downloadStart);
    check.sizeBucket = sizeBucket(pdf.bytes.length);
    check.headers = headerPresence(pdf.headers);

    step = "extract";
    const extractStart = performance.now();
    await store.saveDownloaded(courseId, toListingItem(pdf.resource), pdf.bytes, pdf.headers);
    check.extractMs = Math.round(performance.now() - extractStart);
    const range = await store.readPages(courseId, resource.resourceLocator, 1, 10_000);
    const all = [...range.pages];
    let next = range.nextPage;
    while (next !== null) {
      const more = await store.readPages(courseId, resource.resourceLocator, next);
      all.push(...more.pages);
      next = more.nextPage;
    }
    check.pageCount = range.pageCount;
    check.kinds = kindDistribution(all.map((page) => page.kind));
    check.figures = figureDistribution(all);
    check.charHistogram = charHistogram(all.map((page) => page.chars));

    step = "render";
    const pdfPath = await store.getPdfPath(courseId, resource.resourceLocator);
    const renderStart = performance.now();
    await renderPage(pdfPath, 1, 144);
    check.renderMs = Math.round(performance.now() - renderStart);

    if (popplerAvailable) {
      step = "compare_poppler";
      const popplerStart = performance.now();
      const popplerPages = await extractPages(pdfPath, "poppler");
      check.popplerExtractMs = Math.round(performance.now() - popplerStart);
      check.popplerComparison = compareEngineTexts(all, popplerPages);
      const popplerRenderStart = performance.now();
      await renderPage(pdfPath, 1, 144, "poppler");
      check.popplerRenderMs = Math.round(performance.now() - popplerRenderStart);
    }
    check.ok = true;
  } catch (error) {
    check.error = summarizeError(error, step);
  }
  return check;
}

function describe(error: ErrorSummary | undefined): string {
  if (!error) return "알 수 없음";
  const parts = [`단계 ${error.stage}`, error.name];
  if (error.code) parts.push(error.code);
  if (error.status !== undefined) parts.push(`HTTP ${error.status}`);
  if (error.hint) parts.push(error.hint);
  return parts.join(" / ");
}

function renderSummary(reports: CourseReport[]): string {
  const lines = ["# 로컬 모드 감사 요약", ""];
  for (const report of reports) {
    lines.push(`## ${report.course}`);
    if (!report.listOk) {
      lines.push(`- 목록 조회 실패: ${describe(report.listError)}`, "");
      continue;
    }
    lines.push(`- 목록: 강의자료실 ${report.counts?.courseResource ?? 0}개, 모듈 ${report.counts?.moduleItem ?? 0}개 (${report.listMs ?? "?"}ms)`);
    lines.push(`- 갱신 후보 필드: 강의자료실 [${report.freshnessCandidates?.courseResource.join(", ") || "없음"}], 모듈 [${report.freshnessCandidates?.moduleItem.join(", ") || "없음"}]`);
    lines.push(`- 강의자료실 필드 이름: ${report.keyPaths?.courseResource.join(", ") || "없음"}`);
    lines.push(`- 모듈 필드 이름: ${report.keyPaths?.moduleItem.join(", ") || "없음"}`);
    if (report.counts?.courseResource) {
      lines.push(`- 강의자료실 자료 종류: ${JSON.stringify(report.courseResourceTypes)}, 확장자: ${JSON.stringify(report.courseResourceExtensions)}`);
    }
    for (const download of report.downloads) {
      const sample = `(고른 자료: 종류 ${download.sampleType ?? "?"}, 확장자 ${download.sampleExtension ?? "?"})`;
      const h = download.headers;
      const headerLine = h
        ? `  헤더 Last-Modified ${h.lastModified ? "있음" : "없음"}, ETag ${h.etag ? "있음" : "없음"}, Content-Length ${h.contentLength ? "있음" : "없음"}`
        : undefined;
      if (!download.ok) {
        lines.push(`- ${download.location} 실패 ${sample}: ${describe(download.error)}`);
        if (headerLine) lines.push(`  PDF는 받음, ${download.sizeBucket ?? "크기 모름"}`, headerLine);
        continue;
      }
      lines.push(
        `- ${download.location} ${sample}: ${download.pageCount}쪽, ${download.sizeBucket}, `
        + `종류 ${JSON.stringify(download.kinds)}, 그림 쪽 ${JSON.stringify(download.figures)}, 글자 수 분포 ${JSON.stringify(download.charHistogram)}`,
        headerLine ?? "  헤더 정보 없음",
        `  시간: 받기 ${download.downloadMs}ms, 추출 ${download.extractMs}ms, 1쪽 렌더링 ${download.renderMs}ms`,
      );
      const c = download.popplerComparison;
      if (c) {
        lines.push(
          `  poppler 비교: 쪽 종류 일치 ${c.kindAgree}/${c.pages}, 글자 수 비율 ${c.charRatio ?? "-"}, `
          + `텍스트 유사도 ${c.similarity}, 유사도 0.9 미만 ${c.lowSimilarityPages}쪽`,
          `  poppler 시간: 추출 ${download.popplerExtractMs}ms, 1쪽 렌더링 ${download.popplerRenderMs}ms`,
        );
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** poppler가 있으면 기본 엔진(pdf.js) 결과와 비교한다. 없어도 감사는 진행한다. */
async function preflight(): Promise<boolean> {
  const missing: string[] = [];
  for (const tool of ["pdfinfo", "pdftotext", "pdftocairo"]) {
    try {
      await execFileAsync(tool, ["-v"], { timeout: 10_000 });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") missing.push(tool);
    }
  }
  if (missing.length > 0) {
    process.stderr.write(`[audit] ${missing.join(", ")}이(가) 없어 pdf.js 결과를 poppler와 비교하는 단계는 건너뜁니다.\n`);
    return false;
  }
  return true;
}
