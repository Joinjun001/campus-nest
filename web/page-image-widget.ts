import { App } from "@modelcontextprotocol/ext-apps/app-with-deps";

/**
 * 강의자료 페이지 뷰어.
 *
 * ChatGPT는 도구 결과의 이미지를 뷰어에 넘겨주지만, Claude 앱은 이미지를 빼고 넘겨줄 수 있다.
 * 그래서 결과에 이미지가 없으면 뷰어 전용 도구(load_page_image_for_viewer)로 직접 받아 온다.
 * 이미지는 <img src="data:..."> 대신 캔버스에 그려서, 앱마다 다른 이미지 보안 정책(CSP)에 걸리지 않게 한다.
 */
const root = document.getElementById("root");
if (!root) throw new Error("PDF page image root element is missing.");

const app = new App({ name: "Campus Nest PDF page viewer", version: "1.1.0" });
let lastInput: Record<string, unknown> = {};

app.ontoolinput = (params) => {
  lastInput = isRecord(params.arguments) ? params.arguments : {};
};

app.ontoolresult = (result) => {
  void show(result).catch(() => {
    root.replaceChildren(statusElement("PDF 페이지 이미지를 표시하지 못했습니다."));
  });
};

app.ontoolcancelled = () => {
  root.replaceChildren(statusElement("PDF 페이지 이미지 요청이 취소되었습니다."));
};

await app.connect();

async function show(result: { content?: unknown[] | undefined; structuredContent?: unknown; isError?: boolean | undefined }): Promise<void> {
  if (result.isError) {
    root!.replaceChildren(statusElement("PDF 페이지 이미지를 만들지 못했습니다."));
    return;
  }
  const metadata = isRecord(result.structuredContent) ? result.structuredContent : {};
  let data = imageFromContent(result.content);
  if (!data) {
    root!.replaceChildren(statusElement("페이지 이미지를 불러오는 중…"));
    data = await loadFromServer({ ...lastInput, ...metadata });
  }
  if (!data) throw new Error("no image");

  const title = typeof metadata["title"] === "string" ? metadata["title"] : "강의자료";
  const page = positiveInteger(metadata["page"]) ?? positiveInteger(lastInput["page"]) ?? "?";
  const pageCount = positiveInteger(metadata["pageCount"]) ?? "?";
  const dpi = positiveInteger(metadata["dpi"]);

  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `${title} PDF ${page}페이지`);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();

  const figure = document.createElement("figure");
  const caption = document.createElement("figcaption");
  caption.textContent = `${title} · ${page}/${pageCount}페이지${dpi ? ` · ${dpi} DPI` : ""}`;
  figure.append(canvas, caption);
  root!.replaceChildren(figure);
  reportSize();
}

/** 그린 뒤의 실제 높이를 앱에 알려 카드가 이미지 크기만큼 커지게 한다. 자동 알림이 늦거나 빠질 때를 대비한다. */
function reportSize(): void {
  requestAnimationFrame(() => {
    const height = Math.ceil(document.documentElement.scrollHeight);
    void app.sendSizeChanged({ height }).catch(() => undefined);
  });
}

function imageFromContent(content: readonly unknown[] | undefined): string | null {
  for (const item of content ?? []) {
    if (isRecord(item) && item["type"] === "image" && item["mimeType"] === "image/png"
      && typeof item["data"] === "string" && isBase64(item["data"])) return item["data"];
  }
  return null;
}

async function loadFromServer(source: Record<string, unknown>): Promise<string | null> {
  const courseId = source["courseId"];
  const resourceLocator = source["resourceLocator"];
  const page = positiveInteger(source["page"]);
  if (typeof courseId !== "string" || typeof resourceLocator !== "string" || page === null) return null;
  const dpi = positiveInteger(source["dpi"]) ?? 144;
  const response = await app.callServerTool({
    name: "load_page_image_for_viewer",
    arguments: { courseId, resourceLocator, page, dpi },
  });
  if (response.isError) return null;
  const structured = isRecord(response.structuredContent) ? response.structuredContent : {};
  const data = structured["imageData"];
  return typeof data === "string" && isBase64(data) ? data : imageFromContent(response.content);
}

function isBase64(value: string): boolean {
  return value.length > 0 && /^[A-Za-z0-9+/=]+$/.test(value);
}

function statusElement(message: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "status";
  element.textContent = message;
  return element;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}
