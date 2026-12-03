/**
 * Local demo server for "lend your face to the faceless ghost". No AWS, no build step.
 *   node server.ts        (from apps/noppera; or `corepack pnpm --filter @one-baton/noppera dev`)
 * State lives in memory and is gone when the server stops.
 * The server never receives video or images: a face is 57 numbers, and anything else is refused.
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { memoryStore } from "@one-baton/kit";
import { decodePose, encodePose } from "./src/face/pose.ts";
import { sliderPose } from "./src/face/sliders.ts";
import { createGame } from "./src/game/game.ts";
import { DEFAULT_THRESHOLD } from "./src/game/rule.ts";
import { handleWho, sampleWho, SEED_WHO } from "./src/copy/who.ts";

const here = dirname(fileURLToPath(import.meta.url));
const siteAssets = join(here, "..", "..", "dist", "site"); // MediaPipe wasm and the face model, built by scripts/build-site.sh
const logFile = join(here, "..", "..", "dist", "noppera", "attempts.jsonl"); // git-ignored; scores only
const port = Number(process.env.PORT ?? 5173);
const REAL = "noppera";

// Demo tokens run on a fast clock. The real ghost always uses the real time.
const fastForward = new Map<string, number>();
const game = createGame({ store: memoryStore(), now: (token) => Date.now() + (fastForward.get(token) ?? 0), threshold: Number(process.env.NOPPERA_THRESHOLD ?? DEFAULT_THRESHOLD) });

// Nicknames are codes picked from a fixed list by the id (nobody types a name). The browser turns a code into words in its own language.
const nameOf = handleWho;

// The face the ghost starts with is made by hand and says so: wide eyes, raised brows, open mouth.
await game.start(REAL, "seed", SEED_WHO, { t: encodePose(sliderPose({ jaw: 0.8, brow: 0.7, eye: 0.6 })), src: "slider" });

/** Scores for choosing the threshold later: the number, whether it passed, and whether the person was really copying. No face numbers, no ids. */
const attempts: { at: number; demo: boolean; src: string; score: number; limit: number; passed: boolean; triesLeft: number; mimic: boolean }[] = [];
const recorded = new Set<string>();
async function record(row: (typeof attempts)[number], request: string) {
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

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

async function readJson(req: IncomingMessage, allowed: string[]): Promise<Record<string, unknown> | null> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) return null; // a pose is 76 characters; nothing bigger belongs here
  }
  const body: unknown = JSON.parse(text || "{}");
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  // Extra keys are refused, a claimed score among them: the server works out the score itself.
  return Object.keys(body).every((k) => allowed.includes(k)) ? (body as Record<string, unknown>) : null;
}

const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const isSrc = (v: unknown): v is "cam" | "slider" => v === "cam" || v === "slider";
/** A player may use the real ghost, or a demo ghost that was made for them. */
const tokenFor = async (me: string, token: unknown): Promise<string | null> =>
  token === undefined || token === REAL ? REAL : typeof token === "string" && token.startsWith(`demo-${me}-`) && (await game.exists(token)) ? token : null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const scaled = (pose: Uint8Array, by: number) => pose.map((v) => Math.round(v * by));

/** In a demo token only: sample visitors fail to copy the player's face, then one takes the ghost and lends a face of their own. */
async function runDemo(token: string, face: Uint8Array) {
  const skip = (minutes: number) => fastForward.set(token, (fastForward.get(token) ?? 0) + minutes * 60_000);
  const visitors: [id: string, name: string, effort: number][] = [
    ["sample-1", sampleWho("nairobi", 2), 0.2],
    ["sample-2", sampleWho("lisbon", 4), 0.3],
    ["sample-3", sampleWho("toronto", 5), 0.35],
  ];
  for (const [id, name, effort] of visitors) {
    for (let k = 0; k < 3; k++) {
      await sleep(650);
      skip(4);
      await game.attempt(token, id, { pose: scaled(face, effort + k * 0.02), src: "cam", name }, crypto.randomUUID());
    }
  }
  await sleep(1400);
  skip(9);
  const thief = { id: "sample-4", name: sampleWho("seoul", 3) };
  const close = await game.attempt(token, thief.id, { pose: scaled(face, 0.8), src: "cam", name: thief.name }, crypto.randomUUID());
  if (!(close.ok && close.result.passed)) await game.attempt(token, thief.id, { pose: face, src: "cam", name: thief.name }, crypto.randomUUID());
  await sleep(1200);
  skip(1);
  await game.wear(token, thief.id, { t: encodePose(sliderPose({ smile: -0.8, brow: -0.8, lips: 0.6 })), src: "slider" }, crypto.randomUUID());
}
let demoCount = 0;

async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  if (req.method === "GET" && url.pathname === "/api/state") {
    const me = url.searchParams.get("me");
    const token = isId(me) ? await tokenFor(me, url.searchParams.get("token") ?? undefined) : null;
    if (!isId(me) || !token) return json(res, 400, { error: "bad request" });
    return json(res, 200, { ...(await game.view(token, me))!, token, demo: token !== REAL, holders: await game.holders(token), myName: nameOf(me) });
  }

  if (req.method === "GET" && url.pathname === "/api/attempts") {
    return json(res, 200, { count: attempts.length, rows: attempts });
  }

  if (req.method !== "POST") return json(res, 404, { error: "not found" });

  if (url.pathname === "/api/demo/start") {
    const body = await readJson(req, ["me"]);
    if (!body || !isId(body.me)) return json(res, 400, { error: "bad request" });
    const mine = await game.view(REAL, body.me);
    const pose = decodePose(mine?.face?.t);
    // The demo starts from the face the player has really lent, in a separate token. The real ghost is not touched.
    if (!mine?.isHolder || mine.phase !== "open" || !mine.face || !pose) return json(res, 409, { error: "lend a face first" });
    const token = `demo-${body.me}-${++demoCount}`;
    await game.start(token, body.me, nameOf(body.me), mine.face);
    void runDemo(token, pose).catch((error: unknown) => console.error("demo:", error instanceof Error ? error.message : error));
    return json(res, 200, { token });
  }

  if (url.pathname === "/api/attempt" || url.pathname === "/api/wear") {
    const body = await readJson(req, url.pathname === "/api/wear" ? ["me", "key", "pose", "src", "token"] : ["me", "key", "pose", "src", "token", "mimic"]);
    const pose = decodePose(body?.pose);
    if (!body || !isId(body.me) || !isId(body.key) || !pose || !isSrc(body.src)) return json(res, 400, { error: "bad request" });
    const token = await tokenFor(body.me, body.token);
    if (!token) return json(res, 400, { error: "bad request" });

    if (url.pathname === "/api/wear") {
      const outcome = await game.wear(token, body.me, { t: encodePose(pose), src: body.src }, body.key);
      return json(res, outcome.ok ? 200 : outcome.reason === "too-plain" ? 422 : 409, outcome);
    }
    const outcome = await game.attempt(token, body.me, { pose, src: body.src, name: nameOf(body.me) }, body.key);
    // The attempt's numbers are dropped here. Only the score is kept.
    if (outcome.ok) await record({ at: Date.now(), demo: token !== REAL, src: body.src, score: outcome.result.score, limit: outcome.result.limit, passed: outcome.result.passed, triesLeft: outcome.result.triesLeft, mimic: body.mimic !== false }, `${token}\n${body.key}`);
    return json(res, outcome.ok ? 200 : 409, outcome);
  }
  json(res, 404, { error: "not found" });
}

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
  (url.pathname.startsWith("/api/") ? api(req, res, url) : files(res, url)).catch((error: unknown) => {
    if (!res.headersSent) json(res, 400, { error: "bad request" });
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
