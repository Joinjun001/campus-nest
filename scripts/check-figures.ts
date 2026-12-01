/**
 * 받아 둔 강의자료 PDF의 그림 쪽 판정 결과를 쪽 번호로만 보여 준다. 본문은 출력하지 않는다.
 * 사용법: npm run check:figures -- <PDF 경로> [<PDF 경로> ...]
 * 예(macOS): npm run check:figures -- ~/Library/Application\ Support/CampusNest/course-215024/course-resource-2837791/source.pdf
 */
import { basename, dirname } from "node:path";

import { extractPages, needsPageImage } from "../src/materials/pdf.js";

const paths = process.argv.slice(2);
if (paths.length === 0) {
  process.stderr.write("사용법: npm run check:figures -- <PDF 경로> [<PDF 경로> ...]\n");
  process.exit(1);
}

for (const path of paths) {
  const pages = await extractPages(path);
  const pick = (test: (page: (typeof pages)[number]) => boolean) => pages.filter(test).map((page) => page.page);
  process.stdout.write([
    `${basename(dirname(path))}/${basename(path)} (${pages.length}쪽)`,
    `  그림 쪽(figure): ${pick((page) => page.figure === true).join(", ") || "없음"}`,
    `  글자 수로는 놓쳤던 그림 쪽(kind=text): ${pick((page) => page.figure === true && page.kind === "text").join(", ") || "없음"}`,
    `  원본 이미지를 보여 줄 쪽(figurePages): ${pick(needsPageImage).join(", ") || "없음"}`,
    "",
  ].join("\n"));
}
