/**
 * Local demo server for "lend your face to the faceless ghost". No AWS, no build step.
 *   node server.ts        (from apps/noppera; or `corepack pnpm --filter @one-baton/noppera dev`)
 * State lives in memory and is gone when the server stops.
 * The server never receives video or images: a face is 57 numbers, and anything else is refused.
 * The request logic is src/http/api.ts, shared with the edge Worker (apps/edge); this file is Node: files, timers, the score log.
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { memoryStore } from "@one-baton/kit";
import { DEMO_STEPS, performStep, skippedMs } from "./src/game/demo.ts";
import { createGame } from "./src/game/game.ts";
import { DEFAULT_THRESHOLD } from "./src/game/rule.ts";
import { handleGhost, REAL, seedFace, type ApiReply, type AttemptRow, type GhostPorts } from "./src/http/api.ts";
import { SEED_WHO } from "./src/copy/who.ts";

const here = dirname(fileURLToPath(import.meta.url));
const siteAssets = join(here, "..", "..", "dist", "site"); // MediaPipe wasm and the face model, built by scripts/build-site.sh
const logFile = join(here, "..", "..", "dist", "noppera", "attempts.jsonl"); // git-ignored; scores only
const port = Number(process.env.PORT ?? 5173);

// Demo tokens run on a fast clock. The real ghost always uses the real time.
const fastForward = new Map<string, number>();
const game = createGame({ store: memoryStore(), now: (token) => Date.now() + (fastForward.get(token) ?? 0), threshold: Number(process.env.NOPPERA_THRESHOLD ?? DEFAULT_THRESHOLD) });

await game.start(REAL, "seed", SEED_WHO, seedFace());

const attempts: AttemptRow[] = [];
const recorded = new Set<string>();
async function record(row: AttemptRow, request: string) {
  // A resend of the same request settles with the same answer; it is one try, so it is one line.
  if (recorded.has(request)) return;
  recorded.add(request);
  attempts.push(row);
  try {
    await mkdir(dirname(logFile), { recursive: true });
    await appendFile(logFile, JSON.stringify(row) + "\n");
  } catch {
    /* the log is a convenience; the game does not depend on it */
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** In a demo token only: sample visitors fail to copy the player's face, then one takes the ghost and lends a face of their own. */
async function runDemo(token: string, face: Uint8Array) {
  for (const [i, step] of DEMO_STEPS.entries()) {
    await sleep(step.delayMs);
    fastForward.set(token, skippedMs(i + 1));
    await performStep(game, token, face, step, `demo:${token}:${i}`);
  }
}
let demoCount = 0;

const ports: GhostPorts = {
  game,
  now: () => Date.now(),
  newDemoToken: async (me) => `demo-${me}-${++demoCount}`,
  startDemo: async ({ token, me, name, face, pose }) => {
    await game.start(token, me, name, face);
    void runDemo(token, pose).catch((error: unknown) => console.error("demo:", error instanceof Error ? error.message : error));
  },
  record,
  attempts: () => ({ count: attempts.length, rows: attempts }),
};

/** The whole body as text, or null if it is longer than a pose request ever is. */
async function readText(req: IncomingMessage): Promise<string | null> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) return null; // a pose is 76 characters; nothing bigger belongs here
  }
  return text;
}

const json = (res: ServerResponse, r: ApiReply) => {
  res.writeHead(r.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(r.body));
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".ts": "text/javascript",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
};

/** Resolve a URL path inside `root`, or null if it tries to leave it. */
const inside = (root: string, path: string): string | null => {
  const full = normalize(join(root, path));
  return full === root || full.startsWith(root + sep) ? full : null;
};

async function files(res: ServerResponse, url: URL): Promise<void> {
  const path = decodeURIComponent(url.pathname);
  let file: string | null;
  if (path === "/") file = join(here, "index.html");
  else if (path.startsWith("/src/")) file = inside(join(here, "src"), path.slice(5));
  else if (path.startsWith("/mediapipe/") || path.startsWith("/models/")) file = inside(siteAssets, path.slice(1));
  else file = null;
  if (!file || !(extname(file) in TYPES)) {
    res.writeHead(404).end("not found");
    return;
  }
  try {
    const data = await readFile(file);
    // The browser gets the same TypeScript sources the server and the tests use, with the types stripped.
    const body = extname(file) === ".ts" ? stripTypeScriptTypes(data.toString("utf8")) : data;
    res.writeHead(200, { "content-type": TYPES[extname(file)]!, "cache-control": extname(file) === ".wasm" || extname(file) === ".task" ? "max-age=3600" : "no-store" });
    res.end(body);
  } catch {
    const hint = path.startsWith("/mediapipe/") || path.startsWith("/models/") ? " (run scripts/build-site.sh once to fetch the face model)" : "";
    res.writeHead(404).end("not found" + hint);
  }
}

/** Handles one HTTP request. It does not listen: `node server.ts` below listens with it, and a host (apps/host) may mount it. */
export function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  if (url.pathname.startsWith("/api/")) {
    void handleGhost(ports, { method: req.method ?? "GET", path: url.pathname, query: url.searchParams, body: () => readText(req) }).then((r) => json(res, r));
    return;
  }
  files(res, url).catch((error: unknown) => {
    if (!res.headersSent) json(res, { status: 400, body: { error: "bad request" } });
    console.error(error instanceof Error ? error.message : error);
  });
}

// `node server.ts` starts it. Importing it (the host does) does not.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createServer(handleRequest).listen(port, "127.0.0.1", () => {
    console.log(`noppera demo: http://localhost:${port}/   (threshold ${game.threshold}, sliders ${game.threshold + 10})`);
    console.log(`second player: http://localhost:${port}/?me=b`);
  });
}
