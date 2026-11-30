import { readdir } from "node:fs/promises";

import { countBy, urlSignature } from "../src/audit/local-mode.js";
import { CanvasClient } from "../src/canvas/client.js";
import { loadConfig } from "../src/config.js";
import { isNonDocumentModuleItem } from "../src/learning/lti.js";
import { resolveDataDir } from "../src/storage/paths.js";
import { MaterialStore } from "../src/storage/store.js";

/**
 * 모듈 항목 감사: 동영상처럼 PDF가 아닌 항목을 "열어 보지 않고" 거를 수 있는 신호를 찾는다.
 *
 * 이미 받아 둔 판별 결과(과목 폴더의 module-items.json: pdf / not_pdf)와 Canvas 모듈 항목 API(GET)의 필드를 맞대어,
 * URL 모양·완료 조건 종류별로 PDF와 PDF 아님이 몇 개인지 센다. 브라우저는 띄우지 않는다.
 *
 * 출력에는 과목명·제목·ID·URL 값을 남기지 않는다. URL은 숫자를 :id로 바꾸고 쿼리는 키 이름만 남긴다.
 */
const config = loadConfig();
const client = new CanvasClient({ baseUrl: config.canvasBaseUrl, accessToken: config.canvasAccessToken, timeoutMs: config.requestTimeoutMs });
const dataDir = resolveDataDir();
const store = new MaterialStore(dataDir);

const courseIds = (await readdir(dataDir).catch(() => [] as string[]))
  .map((name) => /^course-(\d+)$/.exec(name)?.[1])
  .filter((id): id is string => typeof id === "string")
  .slice(0, Math.max(config.auditMaxCourses, 10));

if (courseIds.length === 0) {
  process.stdout.write("받아 둔 과목이 없습니다. Claude에서 강의자료 목록을 한 번 조회한 뒤 다시 실행하세요.\n");
  process.exit(0);
}

interface Row { signature: string; completion: string; kind: string; skipped: boolean }
const rows: Row[] = [];

for (const courseId of courseIds) {
  const kinds = await store.readModuleItemKinds(courseId);
  const modules = await client.getAllPages<Record<string, unknown>>(`/api/v1/courses/${courseId}/modules`, {}, config.auditMaxPages);
  for (const module of modules.items) {
    const moduleId = typeof module["id"] === "number" || typeof module["id"] === "string" ? String(module["id"]) : null;
    if (!moduleId) continue;
    const items = await client.getAllPages<Record<string, unknown>>(
      `/api/v1/courses/${courseId}/modules/${moduleId}/items`,
      {},
      config.auditMaxPages,
    );
    for (const item of items.items) {
      if (item["type"] !== "ExternalTool") continue;
      const id = String(item["id"]);
      const requirement = item["completion_requirement"];
      rows.push({
        signature: urlSignature(item["external_url"]),
        completion: typeof requirement === "object" && requirement !== null && typeof (requirement as Record<string, unknown>)["type"] === "string"
          ? String((requirement as Record<string, unknown>)["type"])
          : "(없음)",
        kind: kinds[id]?.kind ?? "unchecked",
        skipped: isNonDocumentModuleItem(item),
      });
    }
  }
}

const groups = new Map<string, Record<string, number>>();
for (const row of rows) {
  const key = `${row.signature} | 완료 조건: ${row.completion}${row.skipped ? " | 지금 규칙으로 건너뜀" : ""}`;
  const counts = groups.get(key) ?? {};
  counts[row.kind] = (counts[row.kind] ?? 0) + 1;
  groups.set(key, counts);
}

const lines = [
  `# 모듈 항목 감사 (과목 ${courseIds.length}개, 외부 학습도구 항목 ${rows.length}개)`,
  "",
  `판별 결과 분포: ${JSON.stringify(countBy(rows, (row) => row.kind))}`,
  "",
  "URL 모양 | 완료 조건 → pdf / not_pdf / unchecked",
  ...[...groups.entries()]
    .sort(([, a], [, b]) => Object.values(b).reduce((x, y) => x + y, 0) - Object.values(a).reduce((x, y) => x + y, 0))
    .map(([key, counts]) => `- ${key} → pdf ${counts["pdf"] ?? 0} / not_pdf ${counts["not_pdf"] ?? 0} / unchecked ${counts["unchecked"] ?? 0}`),
  "",
  "과목명·제목·ID·URL 값은 남기지 않았습니다. 이 결과를 그대로 붙여 넣어 주시면 됩니다.",
];
process.stdout.write(`${lines.join("\n")}\n`);
