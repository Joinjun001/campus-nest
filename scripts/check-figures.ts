/**
 * 받아 둔 강의자료 PDF의 그림 쪽 판정 결과를 쪽 번호로만 보여 준다. 본문은 출력하지 않는다.
 * 사용법: npm run check:figures -- [--detail] <PDF 경로> [<PDF 경로> ...]
 * --detail: 쪽마다 전체·템플릿 도형/이미지 개수와, 걸러지고 남은 것의 크기(쪽 대비 %)를 보여 준다.
 * 예(macOS): npm run check:figures -- --detail "$HOME/Library/Application Support/CampusNest/course-215024/course-resource-2837791/source.pdf"
 */
import { basename, dirname } from "node:path";

import { explainFigurePages } from "../src/materials/figures.js";
import { extractPages, needsPageImage } from "../src/materials/pdf.js";
import { pdfjsPageGraphics } from "../src/materials/pdfjs.js";

const args = process.argv.slice(2);
const detail = args.includes("--detail");
const paths = args.filter((arg) => arg !== "--detail");
if (paths.length === 0) {
  process.stderr.write("사용법: npm run check:figures -- [--detail] <PDF 경로> [<PDF 경로> ...]\n");
  process.exit(1);
}

const sizes = (items: { w: number; h: number }[]) => items.slice(0, 8).map((item) => `${item.w}x${item.h}`).join(" ")
  + (items.length > 8 ? ` …(+${items.length - 8})` : "");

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
    const graphics = await pdfjsPageGraphics(path);
    const page1 = graphics[0];
    if (page1) lines.push(`  쪽 크기: ${Math.round(page1.width)}x${Math.round(page1.height)}pt`);
    lines.push("  쪽 | 판정 | 도형 전체/템플릿 | 이미지 전체/템플릿 | 남은 도형 크기(너비x높이 %) | 남은 이미지 크기");
    explainFigurePages(graphics).forEach((item, index) => {
      lines.push(`  ${index + 1} | ${item.figure ? "그림" : "-"} | ${item.totalShapes}/${item.templateShapes} | ${item.totalImages}/${item.templateImages}`
        + ` | ${sizes(item.shapes) || "-"} | ${sizes(item.images) || "-"}`);
    });
  }
  process.stdout.write(`${lines.join("\n")}\n\n`);
}
