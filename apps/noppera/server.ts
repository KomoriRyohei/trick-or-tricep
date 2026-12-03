/**
 * Local demo server for "lend your face to the faceless ghost". No AWS, no build step.
 *   node server.ts        (from apps/noppera; or `pnpm --filter @one-baton/noppera dev`)
 * State lives in memory and is gone when the server stops.
 * The server never receives video or images: an attempt is 57 numbers, and anything else is refused.
 */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createBatonKit, memoryStore } from "@one-baton/kit";
import { matchScore, MIN_STRENGTH, strength } from "./src/face/match.ts";
import { CHANNELS, decodePose, encodePose, POSE_BYTES } from "./src/face/pose.ts";
import { DEFAULT_THRESHOLD, ghostRule, pointsKey, type GhostPayload } from "./src/game/rule.ts";

const here = dirname(fileURLToPath(import.meta.url));
const siteAssets = join(here, "..", "..", "dist", "site"); // MediaPipe wasm and the face model, built by scripts/build-site.sh
const port = Number(process.env.PORT ?? 5173);
const threshold = Number(process.env.NOPPERA_THRESHOLD ?? DEFAULT_THRESHOLD);
const GHOST = "noppera";

const store = memoryStore();
const kit = createBatonKit<GhostPayload>({ store, config: { policy: "pick", rule: ghostRule(threshold) } });

/** The face the ghost wears before anyone has played: wide eyes, raised brows, open mouth, head leaning. */
function firstFace(): string {
  const pose = new Uint8Array(POSE_BYTES);
  const set = (name: string, value: number) => (pose[CHANNELS.indexOf(name)] = Math.round(value * 255));
  set("jawOpen", 0.8);
  set("browInnerUp", 0.7);
  set("browOuterUpLeft", 0.5);
  set("browOuterUpRight", 0.5);
  set("eyeWideLeft", 0.6);
  set("eyeWideRight", 0.6);
  set("headLeanLeft", 0.4);
  return encodePose(pose);
}
await kit.createToken({ tokenId: GHOST, firstHolder: "seed", payload: { owner: "seed", face: firstFace(), fails: 0 } });

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) throw new Error("too large"); // a pose is 76 characters; nothing bigger belongs here
  }
  const body: unknown = JSON.parse(text || "{}");
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

async function state(me: string) {
  const seen = (await kit.peek(GHOST, me))!;
  const mine = (await store.getApp([pointsKey(me)]))[pointsKey(me)];
  return {
    rev: seen.rev,
    isHolder: seen.isHolder,
    face: seen.payload.face,
    fails: seen.payload.fails,
    holders: seen.version + 1,
    points: (mine?.value as number | undefined) ?? 0,
    threshold,
    minStrength: MIN_STRENGTH,
  };
}

async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  if (req.method === "GET" && url.pathname === "/api/state") {
    const me = url.searchParams.get("me");
    if (!isId(me)) return json(res, 400, { error: "bad id" });
    return json(res, 200, await state(me));
  }

  if (req.method === "POST" && (url.pathname === "/api/attempt" || url.pathname === "/api/wear")) {
    const body = await readJson(req);
    const pose = decodePose(body.pose);
    if (!isId(body.me) || !isId(body.key) || !pose) return json(res, 400, { error: "bad request" });
    const me = body.me;

    if (url.pathname === "/api/wear") {
      if (strength(pose) < MIN_STRENGTH) return json(res, 422, { error: "too plain", strength: strength(pose) });
      const outcome = await kit.arrange(GHOST, { from: me, payload: { owner: me, face: encodePose(pose), fails: 0 }, idempotencyKey: body.key });
      if ("error" in outcome) return json(res, outcome.error === "NOT_HOLDER" ? 403 : 409, outcome);
      return json(res, 200, { ok: true, ...(await state(me)) });
    }

    // The score is computed here, from the stored face, never taken from the client.
    for (let attempt = 0; attempt < 4; attempt++) {
      const seen = (await kit.peek(GHOST, me))!;
      const target = decodePose(seen.payload.face);
      if (seen.isHolder) return json(res, 409, { error: "holder" });
      if (!target) return json(res, 409, { error: "no face" });
      const score = matchScore(target, pose);
      const outcome = await kit.pick(GHOST, { participant: me, index: score, expectVersion: seen.rev, idempotencyKey: body.key, appReads: [pointsKey(seen.payload.owner)] });
      // Someone else tried in the meantime. If the face is still there, the next round judges against it again.
      if ("error" in outcome && outcome.error === "CONTENDED") continue;
      if ("error" in outcome) return json(res, 409, outcome);
      return json(res, 200, { score, passed: outcome.result === "picked" && outcome.handover, threshold });
    }
    return json(res, 503, { error: "CONTENDED" });
  }

  if (req.method === "GET" && url.pathname === "/api/history") {
    const history = (await kit.history(GHOST))!;
    return json(res, 200, { holders: history.holders, uniqueHolders: history.uniqueHolders, ageMs: history.ageMs });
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

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  (url.pathname.startsWith("/api/") ? api(req, res, url) : files(res, url)).catch((error: unknown) => {
    if (!res.headersSent) json(res, 400, { error: "bad request" });
    console.error(error instanceof Error ? error.message : error);
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`noppera demo: http://localhost:${port}/   (threshold ${threshold})`);
  console.log(`second player: http://localhost:${port}/?me=b`);
});
