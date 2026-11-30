import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

import { CanvasClient } from "./canvas/client.js";
import { CanvasService } from "./canvas/service.js";
import { loadConfig } from "./config.js";
import { LocalLearningService, SupportedLmsOrigins, UnsupportedLmsFetcher } from "./learning/local.js";
import { LazyBrowserManager, LtiResourceFetcher } from "./learning/lti.js";
import { createCampusNestMcpServer } from "./mcp/server.js";
import { resolveDataDir } from "./storage/paths.js";
import { MaterialStore } from "./storage/store.js";

/**
 * 로컬 모드 진입점. Claude Desktop·Claude Code가 사용자 컴퓨터에서 stdio로 실행한다.
 * 표준 출력은 MCP 프로토콜 전용이므로 로그는 표준 오류로만 쓴다.
 */
const config = loadConfig();
const client = new CanvasClient({
  baseUrl: config.canvasBaseUrl,
  accessToken: config.canvasAccessToken,
  timeoutMs: config.requestTimeoutMs,
});
const service = new CanvasService(client, config.auditMaxPages);
const idleMs = Number.parseInt(process.env["CAMPUS_NEST_BROWSER_IDLE_MS"] ?? "", 10);
const browsers = new LazyBrowserManager(Number.isSafeInteger(idleMs) && idleMs >= 10_000 ? idleMs : 5 * 60_000);
const dataDir = resolveDataDir();
const store = new MaterialStore(dataDir);
const fetcher = new LtiResourceFetcher(client, config.canvasBaseUrl, browsers, config.auditMaxPages, { moduleItemKinds: store });
// 강의자료 받기는 HY-ON 화면 구조에 맞춰져 있다. 다른 학교면 브라우저를 띄우지 않고 바로 안내한다.
const supported = SupportedLmsOrigins.includes(new URL(config.canvasBaseUrl).origin);
const learning = new LocalLearningService(store, supported ? fetcher : new UnsupportedLmsFetcher());

const server = createCampusNestMcpServer(service, learning);
await server.connect(new StdioServerTransport());
process.stderr.write(`Campus Nest 로컬 모드 시작 (데이터 폴더: ${dataDir})\n`);

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  await server.close().catch(() => undefined);
  await browsers.close();
}

process.stdin.once("end", () => { void shutdown().finally(() => process.exit(0)); });
process.once("SIGINT", () => { void shutdown().finally(() => process.exit(0)); });
process.once("SIGTERM", () => { void shutdown().finally(() => process.exit(0)); });
