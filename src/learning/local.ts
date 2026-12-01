import { ALLOWED_DPI, needsPageImage, renderPage, type Dpi } from "../materials/pdf.js";
import { figurePagesNote } from "../mcp/study-guide.js";
import type { SearchHit } from "../materials/search.js";
import type { MaterialEntry } from "../storage/schemas.js";
import type { MaterialStore} from "../storage/store.js";
import { MaterialStoreError, type ListingItem } from "../storage/store.js";
import type { DownloadedPdf, ListResourcesOptions, LtiResource } from "./lti.js";

/** get_learning_resource_page_image 결과. imageData는 base64 PNG. */
export interface LearningResourcePageImage {
  courseId: string;
  resourceLocator: string;
  title: string;
  page: number;
  pageCount: number;
  dpi: 96 | 144 | 192;
  mimeType: "image/png";
  imageData: string;
  byteLength: number;
  cached: boolean;
}

/** LMS에서 자료 목록을 찾고 PDF를 받는 쪽. 테스트에서는 가짜로 바꿔 끼운다. */
export interface ResourceFetcher {
  listResources(courseId: string, options?: ListResourcesOptions): Promise<LtiResource[]>;
  downloadPdf(courseId: string, locator: string): Promise<DownloadedPdf>;
}

/** 강의자료 받기를 지원하지 않는 학교(Canvas 주소가 HY-ON이 아님)에서 바로 알려 주는 오류 */
export class UnsupportedLmsError extends Error {
  constructor() {
    super("강의자료 받기는 아직 한양대학교 HY-ON(https://learning.hanyang.ac.kr)만 지원합니다. 과목·과제·공지·모듈 조회는 지금 학교에서도 쓸 수 있습니다.");
    this.name = "UnsupportedLmsError";
  }
}

/** HY-ON이 아닌 학교용. 브라우저를 띄우거나 모듈을 하나씩 열지 않고 바로 안내한다. */
export class UnsupportedLmsFetcher implements ResourceFetcher {
  listResources(): Promise<LtiResource[]> {
    return Promise.reject(new UnsupportedLmsError());
  }
  downloadPdf(): Promise<DownloadedPdf> {
    return Promise.reject(new UnsupportedLmsError());
  }
}

export const SupportedLmsOrigins: readonly string[] = ["https://learning.hanyang.ac.kr"];

export interface LocalLearningOptions {
  /** 이 시간 안에 받은 목록이 있으면 LMS에 다시 묻지 않는다. */
  listingTtlMs?: number;
  /** 과목 동기화 한 번에 새로 받을 최대 자료 수 */
  maxSyncDownloads?: number;
  /** 바뀐 자료를 다시 받지 못했을 때, 이 시간 동안은 다시 시도하지 않고 예전 자료를 쓴다. */
  refreshRetryMs?: number;
  now?: () => Date;
}

const Source = "HY-ON 강의자료 (로컬 캐시)";

export interface MaterialSummary {
  resourceLocator: string;
  location: MaterialEntry["location"];
  title: string;
  fileName: string | null;
  moduleName: string | null;
  status: MaterialEntry["status"];
  pageCount: number | null;
  visualPageCount: number | null;
  figurePageCount: number | null;
  downloadedAt: string | null;
}

export interface SyncResult {
  courseId: string;
  downloaded: string[];
  alreadyCached: number;
  failed: { resourceLocator: string; title: string }[];
  remaining: number;
}

/**
 * 로컬 모드의 강의자료 기능. 처음 한 번만 LMS에서 PDF를 받고, 이후에는 전부 로컬에서 처리한다.
 */
export class LocalLearningService {
  private readonly listingTtlMs: number;
  private readonly maxSyncDownloads: number;
  private readonly refreshRetryMs: number;
  private readonly now: () => Date;
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly failedRefreshAt = new Map<string, number>();

  constructor(
    private readonly store: MaterialStore,
    private readonly fetcher: ResourceFetcher,
    options: LocalLearningOptions = {},
  ) {
    this.listingTtlMs = options.listingTtlMs ?? 30 * 60_000;
    this.maxSyncDownloads = options.maxSyncDownloads ?? 5;
    this.refreshRetryMs = options.refreshRetryMs ?? 10 * 60_000;
    this.now = options.now ?? (() => new Date());
  }

  /** 과목의 강의자료 목록. 최근에 받은 목록이 있으면 LMS에 다시 묻지 않는다. */
  async listResources(courseId: string, refresh = false): Promise<Record<string, unknown>> {
    const materials = await this.ensureListing(courseId, refresh);
    return {
      source: Source,
      untrustedContent: true,
      courseId,
      listedAt: materials.listedAt,
      materials: materials.materials.map(summarize),
    };
  }

  /**
   * 페이지 범위를 읽는다. 아직 받지 않은 자료면 먼저 받는다.
   * 원본 쪽 이미지를 함께 보여 줘야 하는 쪽은 figurePages로 따로 알려 준다.
   */
  async readPages(courseId: string, locator: string, fromPage: number, toPage?: number): Promise<Record<string, unknown>> {
    const usedOldCopy = await this.ensureCached(courseId, locator);
    await this.store.ensureFigureInfo(courseId, locator);
    const range = await this.store.readPages(courseId, locator, fromPage, toPage);
    const figurePages = range.pages.filter(needsPageImage).map((page) => page.page);
    const notes = [
      ...(usedOldCopy ? ["LMS에 새 파일이 올라왔지만 받지 못해 예전에 받아 둔 자료를 보여 줍니다."] : []),
      ...(figurePages.length > 0 ? [figurePagesNote(figurePages)] : []),
    ];
    return {
      source: Source,
      untrustedContent: true,
      ...range,
      figurePages,
      ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
    };
  }

  /** 로컬 PDF에서 페이지 이미지를 그린다. */
  async pageImage(courseId: string, locator: string, page: number, dpi: Dpi): Promise<LearningResourcePageImage> {
    if (!ALLOWED_DPI.includes(dpi)) throw new MaterialStoreError("지원하지 않는 해상도입니다.", "invalid_range");
    await this.ensureCached(courseId, locator);
    const range = await this.store.readPages(courseId, locator, page, page);
    const image = await renderPage(await this.store.getPdfPath(courseId, locator), page, dpi);
    return {
      courseId,
      resourceLocator: locator,
      title: range.title,
      page,
      pageCount: range.pageCount,
      dpi,
      mimeType: "image/png",
      imageData: image.toString("base64"),
      byteLength: image.length,
      cached: true,
    };
  }

  /** 받아 둔 강의자료에서 검색한다. 받지 않은 자료는 검색되지 않는다. */
  async search(query: string, courseIds: string[] = [], limit = 20): Promise<Record<string, unknown>> {
    const hits: SearchHit[] = await this.store.search(courseIds, query, limit);
    let notDownloaded = 0;
    const searched = courseIds.length > 0 ? courseIds : await this.store.listCachedCourseIds();
    for (const courseId of searched) {
      notDownloaded += (await this.store.listMaterials(courseId)).materials
        .filter((entry) => entry.status === "not_downloaded" || entry.status === "error").length;
    }
    return {
      source: Source,
      untrustedContent: true,
      query,
      hits,
      ...(notDownloaded > 0
        ? { note: `아직 받지 않은 자료 ${notDownloaded}개는 검색되지 않았습니다. sync_course_learning_resources로 먼저 받을 수 있습니다.` }
        : {}),
    };
  }

  /** 과목의 강의자료를 한꺼번에 받아 둔다. 이미 받은 자료는 건너뛴다. */
  async syncCourse(courseId: string): Promise<SyncResult> {
    const materials = await this.ensureListing(courseId, true);
    const targets = materials.materials.filter((entry) => entry.status === "not_downloaded" || entry.status === "error" || entry.status === "stale");
    const alreadyCached = materials.materials.filter((entry) => entry.status === "cached").length;
    const downloaded: string[] = [];
    const failed: SyncResult["failed"] = [];
    for (const entry of targets.slice(0, this.maxSyncDownloads)) {
      try {
        await this.download(courseId, entry.resourceLocator);
        downloaded.push(entry.resourceLocator);
      } catch {
        failed.push({ resourceLocator: entry.resourceLocator, title: entry.title });
      }
    }
    return { courseId, downloaded, alreadyCached, failed, remaining: Math.max(0, targets.length - this.maxSyncDownloads) };
  }

  private async ensureListing(courseId: string, refresh: boolean) {
    const current = await this.store.listMaterials(courseId);
    const fresh = current.listedAt !== null
      && this.now().getTime() - new Date(current.listedAt).getTime() < this.listingTtlMs;
    if (fresh && !refresh) return current;
    const resources = await this.fetcher.listResources(courseId, { recheck: refresh });
    return this.store.syncListing(courseId, resources.map(toListingItem));
  }

  /**
   * 받아 둔 자료가 없거나 LMS에서 바뀐 것으로 확인됐으면 새로 받는다.
   * 바뀐 자료를 다시 받지 못하면 예전 자료로 계속 공부할 수 있게 하고 true를 돌려준다.
   */
  private async ensureCached(courseId: string, locator: string): Promise<boolean> {
    const cached = await this.store.isCached(courseId, locator);
    if (cached && !(await this.store.isStale(courseId, locator))) return false;
    const key = `${courseId}:${locator}`;
    const failedAt = this.failedRefreshAt.get(key);
    // LMS가 응답하지 않을 때 읽을 때마다 다시 받느라 오래 기다리지 않도록, 실패 직후에는 예전 자료를 바로 쓴다.
    if (cached && failedAt !== undefined && this.now().getTime() - failedAt < this.refreshRetryMs) return true;
    try {
      await this.download(courseId, locator);
      this.failedRefreshAt.delete(key);
      return false;
    } catch (error) {
      if (cached) {
        this.failedRefreshAt.set(key, this.now().getTime());
        return true;
      }
      throw error;
    }
  }

  /** 같은 자료를 동시에 두 번 받지 않도록 진행 중인 다운로드를 공유한다. */
  private download(courseId: string, locator: string): Promise<void> {
    const key = `${courseId}:${locator}`;
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const task = (async () => {
      let pdf: DownloadedPdf;
      try {
        pdf = await this.fetcher.downloadPdf(courseId, locator);
      } catch (error) {
        const entry = (await this.store.listMaterials(courseId)).materials.find((item) => item.resourceLocator === locator);
        if (entry) await this.store.recordError(courseId, entryToListingItem(entry), "강의자료를 받지 못했습니다.");
        throw error;
      }
      await this.store.saveDownloaded(courseId, toListingItem(pdf.resource), pdf.bytes, pdf.headers);
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, task);
    return task;
  }
}

export function toListingItem(resource: LtiResource): ListingItem {
  return {
    resourceLocator: resource.resourceLocator,
    location: resource.location,
    resourceId: resource.resourceId,
    moduleId: resource.moduleId,
    moduleItemId: resource.moduleItemId,
    moduleName: resource.moduleName,
    title: resource.title,
    fileName: resource.fileName,
    position: resource.position,
    modulePosition: resource.modulePosition,
    published: resource.published,
    raw: resource.raw,
  };
}

function entryToListingItem(entry: MaterialEntry): ListingItem {
  const [kind, id] = entry.resourceLocator.split(":") as [string, string];
  return {
    resourceLocator: entry.resourceLocator,
    location: entry.location,
    resourceId: kind === "course-resource" ? id : null,
    moduleId: null,
    moduleItemId: kind === "module-item" ? id : null,
    moduleName: entry.moduleName,
    title: entry.title,
    fileName: entry.fileName,
    position: entry.position,
    modulePosition: entry.modulePosition,
    published: entry.published,
    raw: {},
  };
}

function summarize(entry: MaterialEntry): MaterialSummary {
  return {
    resourceLocator: entry.resourceLocator,
    location: entry.location,
    title: entry.title,
    fileName: entry.fileName,
    moduleName: entry.moduleName,
    status: entry.status,
    pageCount: entry.pageCount,
    visualPageCount: entry.visualPageCount,
    figurePageCount: entry.figurePageCount ?? null,
    downloadedAt: entry.downloadedAt,
  };
}
