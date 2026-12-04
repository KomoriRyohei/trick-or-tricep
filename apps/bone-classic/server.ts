/**
 * Local server for Bone Classic. No build step, and no AI: the house judge answers (the AI exists only on Cloudflare).
 *   node server.ts        (from apps/bone-classic; or `corepack pnpm --filter @one-baton/bone-classic dev`)
 * State lives in memory and is gone when the server stops. The request logic is src/http/api.ts, shared with the edge Worker
 * (apps/edge); this file is Node: files, and timers for the microphone's alarm (a Durable Object has a real alarm).
 */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createArena, type Arena } from "./src/game/arena.ts";
import { memoryStorage } from "./src/game/storage.ts";
import { handleBone, MAX_BODY_CHARS, type ApiReply } from "./src/http/api.ts";
import { arenaKey, WORLD, worldSeason } from "./src/shared/params.ts";
import { cameraAllowed } from "./src/shared/tag.ts";

const here = dirname(fileURLToPath(import.meta.url));
/** The folders the browser loads. The server-side folders (game, http, judge) are never sent. */
export const BROWSER_DIRS = ["client", "shared", "copy"] as const;

interface Entry {
  arena: Arena;
  storage: ReturnType<typeof memoryStorage>;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface BoneOptions {
  now?: () => number;
  /** The season of the world arena (requirements 20.11). Default: the environment variable `WORLD_SEASON`, else "1". */
  worldSeason?: string;
  /** The camera option of the tag team (requirements 22.25). Default: the environment variable `TAG_CAMERA` ("off" switches it off), else on. */
  tagCamera?: boolean;
}

/** The text of a request body, or `null` if it is longer than any real request. */
async function readText(req: IncomingMessage): Promise<string | null> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > MAX_BODY_CHARS) return null;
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
  ".ts": "text/javascript",
  // the pose model's runtime and model, served from this site (scripts/build-site.sh writes dist/site): the page never asks a third party
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
};
/** Where scripts/build-site.sh puts the pose estimator's runtime (wasm) and model, relative to the repository's root. */
const site = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "dist", "site");

/** Resolve a URL path inside `root`, or null if it tries to leave it. */
const inside = (root: string, path: string): string | null => {
  const full = normalize(join(root, path));
  return full === root || full.startsWith(root + sep) ? full : null;
};

async function files(res: ServerResponse, url: URL): Promise<void> {
  const path = decodeURIComponent(url.pathname);
  let file: string | null = null;
  if (path === "/") file = join(here, "index.html");
  else {
    const m = /^\/src\/([a-z]+)\/(.+)$/.exec(path);
    if (m && (BROWSER_DIRS as readonly string[]).includes(m[1]!)) file = inside(join(here, "src", m[1]!), m[2]!);
    // /vendor/mediapipe/... and /vendor/models/... (the tag team's camera; absent until scripts/build-site.sh has run)
    const v = /^\/vendor\/(mediapipe|models)\/(.+)$/.exec(path);
    if (v) file = inside(join(site, v[1]!), v[2]!);
  }
  if (!file || !(extname(file) in TYPES)) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found");
    return;
  }
  try {
    const data = await readFile(file);
    // The browser gets the same TypeScript sources the server and the tests use, with the types stripped.
    const body = extname(file) === ".ts" ? stripTypeScriptTypes(data.toString("utf8")) : data;
    res.writeHead(200, { "content-type": TYPES[extname(file)]!, "cache-control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found");
  }
}

/** One handler with its own arenas in memory. It does not listen: `node server.ts` below listens with it, and `apps/host` mounts it. */
export function createBoneHandler(options: BoneOptions = {}): (req: IncomingMessage, res: ServerResponse) => void {
  const now = options.now ?? Date.now;
  const arenas = new Map<string, Entry>();

  function arm(entry: Entry): void {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    const at = entry.storage.alarm;
    if (at === null) return;
    entry.timer = setTimeout(() => {
      entry.storage.alarm = null;
      entry.timer = null;
      entry.arena.alarm().then(() => arm(entry), (error: unknown) => console.error("alarm:", error instanceof Error ? error.message : error));
    }, Math.max(0, at - now()));
    entry.timer.unref();
  }

  const season = worldSeason(options.worldSeason ?? process.env.WORLD_SEASON);
  const tagCamera = options.tagCamera ?? cameraAllowed(process.env.TAG_CAMERA);
  const arenaFor = (id: string): Arena => {
    // the world of each season is its own arena in memory; the arena still knows itself as "world"
    const key = arenaKey(id, season);
    let entry = arenas.get(key);
    if (!entry) {
      const storage = memoryStorage();
      entry = { arena: createArena({ storage, now, world: id === WORLD, arenaId: id, tagCamera }), storage, timer: null };
      arenas.set(key, entry);
    }
    return entry.arena;
  };

  return (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      void handleBone(arenaFor, { method: req.method ?? "GET", path: url.pathname, query: url.searchParams, body: () => readText(req) }).then((r) => {
        for (const entry of arenas.values()) arm(entry);
        json(res, r);
      });
      return;
    }
    files(res, url).catch((error: unknown) => {
      if (!res.headersSent) json(res, { status: 400, body: { error: "bad request" } });
      console.error(error instanceof Error ? error.message : error);
    });
  };
}

// `node server.ts` starts it. Importing it (the host does) does not.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 5174);
  createServer(createBoneHandler()).listen(port, "127.0.0.1", () => {
    console.log(`bone classic: http://localhost:${port}/   (house judge only; try /?arena=test&say=Abs%3F%20That%27s%20a%20xylophone!&loud=80)`);
  });
}
