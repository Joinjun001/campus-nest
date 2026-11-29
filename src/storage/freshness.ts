import type { MetaFile } from "./schemas.js";
import type { ListingItem } from "./store.js";

export interface FreshnessResult {
  stale: boolean;
  reason: string | null;
}

/**
 * 캐시 갱신 기준 (2026-11-30 HY-ON 로컬 모드 감사 결과로 정함)
 *
 * - 목록에는 수정 시각·크기·해시 같은 필드가 없다. 대신 강의자료실 항목에는 파일을 가리키는
 *   `commons_content.content_id`가 있다. 파일을 바꿔 올리면 이 값이 바뀐다고 보고, 목록을 볼 때마다 비교한다.
 *   목록은 어차피 가져오므로 추가 비용이 없다.
 * - 모듈 항목 목록에는 파일을 가리키는 값이 없다. PDF 응답에는 ETag·Last-Modified가 있지만,
 *   그걸 보려면 자료마다 브라우저로 열어야 해서(자료당 5~10초) 목록을 볼 때 확인하지 않는다.
 *   받을 때 ETag를 기록만 해 둔다.
 */
export function freshnessKey(item: ListingItem, headers: Record<string, string>): MetaFile["freshness"] {
  const contentId = item.location === "course_resource" ? contentIdOf(item.raw) : null;
  if (contentId) return { method: "listing_field", value: `commons_content.content_id=${contentId}` };
  const lowered = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  const etag = lowered.get("etag");
  if (etag) return { method: "http_headers", value: `etag=${etag}` };
  const lastModified = lowered.get("last-modified");
  if (lastModified) return { method: "http_headers", value: `last-modified=${lastModified}` };
  return { method: null, value: null };
}

/** 캐시가 LMS의 현재 자료와 같은지 판단한다. 목록에서 바로 알 수 있는 기준만 확인한다. */
export function checkFreshness(meta: MetaFile, listing: ListingItem): FreshnessResult {
  if (meta.resourceLocator !== listing.resourceLocator) {
    throw new Error("다른 자료의 메타데이터로 갱신 여부를 판단할 수 없습니다.");
  }
  if (meta.freshness.method === "listing_field") {
    const current = contentIdOf(listing.raw);
    if (current && `commons_content.content_id=${current}` !== meta.freshness.value) {
      return { stale: true, reason: "강의자료실 파일이 새로 올라왔습니다." };
    }
  }
  return { stale: false, reason: null };
}

function contentIdOf(raw: Record<string, unknown>): string | null {
  const commons = raw["commons_content"];
  if (!commons || typeof commons !== "object") return null;
  const value = (commons as Record<string, unknown>)["content_id"];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}
