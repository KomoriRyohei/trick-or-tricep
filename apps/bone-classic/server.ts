/**
 * Local server for the Trick or Tricep hall. No build step, and no AI: the house judge answers (the AI exists only on Cloudflare).
 *   node server.ts        (from apps/bone-classic; or `corepack pnpm --filter @one-baton/bone-classic dev`)
 * State lives in memory (one object per contest) and is gone when the server stops. The request logic is src/http/hall-api.ts, shared
 * with the edge Worker (apps/edge); this file is Node: files. A contest has no timer: a lease ends at the next look (requirements 23).
 */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createContest, type Contest } from "./src/game/contest.ts";
import { memoryStorage } from "./src/game/storage.ts";
import { MAX_BODY_CHARS, type ApiReply } from "./src/http/api.ts";
import { handleHall, HALL_PREFIX } from "./src/http/hall-api.ts";
import { cameraAllowed } from "./src/shared/contest.ts";

const here = dirname(fileURLToPath(import.meta.url));
/** The folders the browser loads. The server-side folders (game, http, judge) are never sent. */
export const BROWSER_DIRS = ["client", "shared", "copy"] as const;

export interface BoneOptions {
  now?: () => number;
  /** The camera option (`TAG_CAMERA`, requirements 23.32). Default: the environment variable `TAG_CAMERA` ("off" switches it off), else on. */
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
  // the page's one web font (Fredoka 600, SIL OFL), from this origin (requirements 24.9)
  ".woff2": "font/woff2",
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
  // The hall is the page at "/" (a contest id in the address is the page's own business). `/hall` is kept for the links of the first build.
  if (path === "/" || path === "/hall") file = join(here, "hall.html");
  else {
    const m = /^\/src\/([a-z]+)\/(.+)$/.exec(path);
    if (m && (BROWSER_DIRS as readonly string[]).includes(m[1]!)) file = inside(join(here, "src", m[1]!), m[2]!);
    // /vendor/mediapipe/... and /vendor/models/... (the athlete's camera; absent until scripts/build-site.sh has run)
    const v = /^\/vendor\/(mediapipe|models)\/(.+)$/.exec(path);
    if (v) file = inside(join(site, v[1]!), v[2]!);
    // /fonts/<name>.woff2, from this app's fonts folder and nowhere else
    const f = /^\/fonts\/([a-z0-9-]+\.woff2)$/.exec(path);
    if (f) file = inside(join(here, "fonts"), f[1]!);
  }
  if (!file || !(extname(file) in TYPES)) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found");
    return;
  }
  try {
    const data = await readFile(file);
    // The browser gets the same TypeScript sources the server and the tests use, with the types stripped.
    const body = extname(file) === ".ts" ? stripTypeScriptTypes(data.toString("utf8")) : data;
    res.writeHead(200, { "content-type": TYPES[extname(file)]!, "cache-control": extname(file) === ".woff2" ? "public, max-age=86400" : "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found");
  }
}

/** One handler with its own contests in memory. It does not listen: `node server.ts` below listens with it, and `apps/host` mounts it. */
export function createBoneHandler(options: BoneOptions = {}): (req: IncomingMessage, res: ServerResponse) => void {
  const now = options.now ?? Date.now;
  const camera = options.tagCamera ?? cameraAllowed(process.env.TAG_CAMERA);
  const contests = new Map<string, Contest>();
  const contestFor = (id: string): Contest => {
    let c = contests.get(id);
    if (!c) {
      // Node has no AI: the house judge answers (requirements 7.3, 23.29)
      c = createContest({ storage: memoryStorage(), now, id, camera });
      contests.set(id, c);
    }
    return c;
  };

  return (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname.startsWith(HALL_PREFIX)) {
      void handleHall(contestFor, { method: req.method ?? "GET", path: url.pathname, query: url.searchParams, body: () => readText(req) }).then((r) => json(res, r));
      return;
    }
    // any other /api/ path (the arena's old routes included) is not found
    if (url.pathname.startsWith("/api/")) {
      json(res, { status: 404, body: { error: "not found" } });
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
    console.log(`Trick or Tricep: http://localhost:${port}/   (house judge only; open it twice to be two people: the second tab is a new person)`);
  });
}
