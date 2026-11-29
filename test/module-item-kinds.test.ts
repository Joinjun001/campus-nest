import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { NotPdfRecheckMs, planModuleChecks } from "../src/learning/lti.js";
import { MaterialStore } from "../src/storage/store.js";

const now = new Date("2026-11-30T00:00:00.000Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const items = ["1", "2", "3", "4"].map((moduleItemId) => ({ moduleItemId }));

describe("모듈 항목 판별 계획", () => {
  it("PDF로 확인된 항목은 다시 열지 않고, PDF가 아닌 항목은 일주일 동안 건너뛴다", () => {
    const plan = planModuleChecks(items, {
      "1": { kind: "pdf", checkedAt: ago(30 * 24 * 3600_000) },
      "2": { kind: "not_pdf", checkedAt: ago(NotPdfRecheckMs - 1000) },
      "3": { kind: "not_pdf", checkedAt: ago(NotPdfRecheckMs + 1000) },
      "99": { kind: "pdf", checkedAt: ago(0) },
    }, now, false);
    expect(plan.knownPdf.map((item) => item.moduleItemId)).toEqual(["1"]);
    expect(plan.check.map((item) => item.moduleItemId)).toEqual(["3", "4"]);
    expect(Object.keys(plan.keep).sort()).toEqual(["1", "2"]);
  });

  it("다시 확인하면 PDF가 아니었던 항목도 연다", () => {
    const plan = planModuleChecks(items, {
      "1": { kind: "pdf", checkedAt: ago(0) },
      "2": { kind: "not_pdf", checkedAt: ago(0) },
    }, now, true);
    expect(plan.knownPdf.map((item) => item.moduleItemId)).toEqual(["1"]);
    expect(plan.check.map((item) => item.moduleItemId)).toEqual(["2", "3", "4"]);
  });

  it("미래 시각으로 기록된 결과는 믿지 않고 다시 연다", () => {
    const plan = planModuleChecks([{ moduleItemId: "2" }], {
      "2": { kind: "not_pdf", checkedAt: new Date(now.getTime() + 60_000).toISOString() },
    }, now, false);
    expect(plan.check).toHaveLength(1);
  });
});

describe("모듈 항목 판별 저장", () => {
  let dataDir: string | undefined;
  afterEach(async () => {
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  it("과목 폴더에 저장하고 다시 읽는다", async () => {
    dataDir = await mkdtemp(join(tmpdir(), "nest-kinds-"));
    const store = new MaterialStore(dataDir);
    expect(await store.readModuleItemKinds("12345")).toEqual({});
    const items = { "901": { kind: "pdf" as const, checkedAt: now.toISOString() } };
    await store.writeModuleItemKinds("12345", items);
    expect(await store.readModuleItemKinds("12345")).toEqual(items);
  });

  it("깨진 파일은 빈 결과로 본다", async () => {
    dataDir = await mkdtemp(join(tmpdir(), "nest-kinds-"));
    await mkdir(join(dataDir, "course-12345"), { recursive: true });
    await writeFile(join(dataDir, "course-12345", "module-items.json"), "{ not json");
    expect(await new MaterialStore(dataDir).readModuleItemKinds("12345")).toEqual({});
  });
});
