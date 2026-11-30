import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const root = join(import.meta.dirname, "..");
const fixture = join(import.meta.dirname, "fixtures", "slides-3p.pdf");

/**
 * Claude Desktop은 확장 프로그램을 Electron utility 프로세스로 실행한다(process.versions.electron 있음, process.type === "utility").
 * 별도 Node 프로세스에서 이 환경을 흉내 내고 pdf.js 추출·렌더링이 되는지, process.type이 되돌아오는지 확인한다.
 */
describe("Electron utility 프로세스에서 pdf.js", () => {
  it("브라우저로 잘못 판단하지 않고 추출·렌더링한다", async () => {
    const script = `
      Object.defineProperty(process.versions, "electron", { value: "45.3.3", enumerable: true, configurable: true });
      process.type = "utility";
      const { extractPages, renderPage } = await import(${JSON.stringify(join(root, "src", "materials", "pdf.ts"))});
      const pages = await extractPages(${JSON.stringify(fixture)}, "pdfjs");
      const image = await renderPage(${JSON.stringify(fixture)}, 2, 96, "pdfjs");
      console.log(JSON.stringify({ kinds: pages.map((page) => page.kind), png: image.subarray(0, 4).toString("hex"), type: process.type }));
    `;
    const { stdout } = await execFileAsync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { cwd: root, timeout: 60_000 });
    const result = JSON.parse(stdout.trim().split("\n").at(-1) ?? "{}") as { kinds: string[]; png: string; type: string };
    expect(result.kinds).toEqual(["text", "visual", "empty"]);
    expect(result.png).toBe("89504e47");
    expect(result.type).toBe("utility");
  }, 90_000);
});
