/**
 * 받아 둔 강의자료 PDF의 그림 쪽 판정 결과를 쪽 번호로만 보여 준다. 본문은 출력하지 않는다.
 * 사용법: npm run check:figures -- [--detail] <PDF 경로> [<PDF 경로> ...]
 * --detail: 쪽마다 판정 근거(다이어그램 도형 수, 넓어서 뺀 도형 수, 큰 이미지 수, 글자를 지운 잉크 %)를 숫자로만 보여 준다.
 * 예(macOS): npm run check:figures -- --detail "$HOME/Library/Application Support/CampusNest/course-<과목ID>/course-resource-<자료ID>/source.pdf"
 */
import { basename, dirname } from "node:path";

import { extractPages, needsPageImage } from "../src/materials/pdf.js";
import { explainFigurePages, FIGURE_INK_RATIO, MIN_FIGURE_SHAPES } from "../src/materials/figures.js";
import { pdfjsInkPages, pdfjsPageGraphics } from "../src/materials/pdfjs.js";

const args = process.argv.slice(2);
const detail = args.includes("--detail");
const paths = args.filter((arg) => arg !== "--detail");
if (paths.length === 0) {
  process.stderr.write("사용법: npm run check:figures -- [--detail] <PDF 경로> [<PDF 경로> ...]\n");
  process.exit(1);
}

for (const path of paths) {
  const pages = await extractPages(path);
  const pick = (test: (page: (typeof pages)[number]) => boolean) => pages.filter(test).map((page) => page.page);
  const lines = [
    `${basename(dirname(path))}/${basename(path)} (${pages.length}쪽)`,
    `  그림 쪽(figure): ${pick((page) => page.figure === true).join(", ") || "없음"}`,
    `  글자 수로는 놓쳤던 그림 쪽(kind=text): ${pick((page) => page.figure === true && page.kind === "text").join(", ") || "없음"}`,
    `  원본 이미지를 보여 줄 쪽(figurePages): ${pick(needsPageImage).join(", ") || "없음"}`,
  ];
  if (detail) {
    lines.push(`  쪽 | 판정 | 근거 | 다이어그램 도형(${MIN_FIGURE_SHAPES}개 이상이면 그림) | 넓어서 뺀 도형 | 큰 이미지 | 잉크 %(${FIGURE_INK_RATIO * 100} 이상이면 그림)`);
    explainFigurePages(await pdfjsPageGraphics(path), await pdfjsInkPages(path)).forEach((item, index) => {
      lines.push(`  ${index + 1} | ${item.figure ? "그림" : "-"} | ${item.reasons.join("+") || "-"} | ${item.diagramShapes} | ${item.wideShapes} | ${item.images} | ${item.inkPercent}`);
    });
  }
  process.stdout.write(`${lines.join("\n")}\n\n`);
}
