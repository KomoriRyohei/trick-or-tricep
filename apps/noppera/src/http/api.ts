/**
 * The ghost's request logic with no HTTP server in it: (method, path, query, body) in, (status, json) out.
 * The Node server (`server.ts`) and the edge Worker (`apps/edge`) both call it. What differs between them (where the state
 * lives, how the demo is driven, whether scores are logged) comes in as `GhostPorts`.
 * The server never receives video or images: a face is 57 numbers, and anything else is refused.
 */
import { handleWho } from "../copy/who.ts";
import { decodePose, encodePose } from "../face/pose.ts";
import { sliderPose } from "../face/sliders.ts";
import type { Game } from "../game/game.ts";
import type { Face } from "../game/rule.ts";

export const REAL = "noppera";
const MAX_BODY_CHARS = 4096;

/** The face the real ghost starts with. Made by hand, and says so: wide eyes, raised brows, open mouth. */
export const seedFace = (): Face => ({ t: encodePose(sliderPose({ jaw: 0.8, brow: 0.7, eye: 0.6 })), src: "slider" });

export interface ApiRequest {
  method: string;
  /** The pathname without the query. */
  path: string;
  query: URLSearchParams;
  /** The body as text, or `null` if it is too large. Only the routes that need a body call it. */
  body(): Promise<string | null>;
}

export interface ApiReply {
  status: number;
  body: unknown;
}

/** Scores for choosing the threshold later. No face numbers, no ids. */
export interface AttemptRow {
  at: number;
  demo: boolean;
  src: string;
  score: number;
  limit: number;
  passed: boolean;
  triesLeft: number;
  mimic: boolean;
}

export interface DemoStart {
  token: string;
  me: string;
  name: string;
  face: Face;
  pose: Uint8Array;
}

export interface GhostPorts {
  game: Game;
  now(): number;
  /** A new, unused demo token for this player: `demo-<me>-<n>`. */
  newDemoToken(me: string): Promise<string>;
  /** Make the demo ghost and let the sample visitors come. It returns once the ghost exists, not when the demo is over. */
  startDemo(demo: DemoStart): Promise<void>;
  /** The score log. Left out where there is nowhere to keep it. */
  record?(row: AttemptRow, request: string): Promise<void>;
  attempts?(): { count: number; rows: AttemptRow[] };
}

/** `target` is the token (the ghost) the request is about. On the edge it names the Durable Object. */
export type GhostPlan = { reply: ApiReply } | { target: string; run: (ports: GhostPorts) => Promise<ApiReply> };

const json = (status: number, body: unknown): ApiReply => ({ status, body });
const bad = (): ApiReply => json(400, { error: "bad request" });
const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const isSrc = (v: unknown): v is "cam" | "slider" => v === "cam" || v === "slider";

async function readJson(req: ApiRequest, allowed: string[]): Promise<Record<string, unknown> | null> {
  const text = await req.body();
  if (text === null || text.length > MAX_BODY_CHARS) return null; // a pose is 76 characters; nothing bigger belongs here
  const body: unknown = JSON.parse(text || "{}");
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  // Extra keys are refused, a claimed score among them: the server works out the score itself.
  return Object.keys(body).every((k) => allowed.includes(k)) ? (body as Record<string, unknown>) : null;
}

/**
 * A player may use the real ghost, or a demo ghost that was made for them (`demo-<me>-<n>`). Anything else is null.
 * Whether that demo ghost exists is checked when the request runs.
 */
function targetFor(me: string, token: unknown): string | null {
  if (token === undefined || token === REAL) return REAL;
  return typeof token === "string" && new RegExp(`^demo-${me}-[0-9]+$`).test(token) ? token : null;
}

const alive = async (game: Game, target: string): Promise<boolean> => target === REAL || (await game.exists(target));

async function plan(req: ApiRequest): Promise<GhostPlan> {
  const { method, path, query } = req;

  if (method === "GET" && path === "/api/state") {
    const me = query.get("me");
    if (!isId(me)) return { reply: bad() };
    const token = query.get("token") ?? undefined;
    const target = targetFor(me, token);
    if (!target) return { reply: bad() };
    return {
      target,
      run: async ({ game }) => {
        if (!(await alive(game, target))) return bad();
        return json(200, { ...(await game.view(target, me))!, token: target, demo: target !== REAL, holders: await game.holders(target), myName: handleWho(me) });
      },
    };
  }

  if (method === "GET" && path === "/api/attempts") {
    return { target: REAL, run: async (p) => (p.attempts ? json(200, p.attempts()) : json(404, { error: "not found" })) };
  }

  if (method !== "POST") return { reply: json(404, { error: "not found" }) };

  if (path === "/api/demo/start") {
    const body = await readJson(req, ["me"]);
    if (!body || !isId(body.me)) return { reply: bad() };
    const me = body.me;
    return {
      target: REAL,
      run: async (p) => {
        const mine = await p.game.view(REAL, me);
        const pose = decodePose(mine?.face?.t);
        // The demo starts from the face the player has really lent, in a separate token. The real ghost is not touched.
        if (!mine?.isHolder || mine.phase !== "open" || !mine.face || !pose) return json(409, { error: "lend a face first" });
        const token = await p.newDemoToken(me);
        await p.startDemo({ token, me, name: handleWho(me), face: mine.face, pose });
        return json(200, { token });
      },
    };
  }

  if (path === "/api/attempt" || path === "/api/wear") {
    const wear = path === "/api/wear";
    const body = await readJson(req, wear ? ["me", "key", "pose", "src", "token"] : ["me", "key", "pose", "src", "token", "mimic"]);
    const pose = decodePose(body?.pose);
    if (!body || !isId(body.me) || !isId(body.key) || !pose || !isSrc(body.src)) return { reply: bad() };
    const me: string = body.me;
    const key: string = body.key;
    const src: "cam" | "slider" = body.src;
    const target = targetFor(me, body.token);
    if (!target) return { reply: bad() };
    return {
      target,
      run: async (p) => {
        if (!(await alive(p.game, target))) return bad();
        if (wear) {
          const outcome = await p.game.wear(target, me, { t: encodePose(pose), src }, key);
          return json(outcome.ok ? 200 : outcome.reason === "too-plain" ? 422 : 409, outcome);
        }
        const outcome = await p.game.attempt(target, me, { pose, src, name: handleWho(me) }, key);
        // The attempt's numbers are dropped here. Only the score is kept.
        if (outcome.ok && p.record) {
          const r = outcome.result;
          await p.record({ at: p.now(), demo: target !== REAL, src, score: r.score, limit: r.limit, passed: r.passed, triesLeft: r.triesLeft, mimic: body.mimic !== false }, `${target}\n${key}`);
        }
        return json(outcome.ok ? 200 : 409, outcome);
      },
    };
  }

  return { reply: json(404, { error: "not found" }) };
}

const failed = (error: unknown): ApiReply => {
  console.error(error instanceof Error ? error.message : error);
  return bad();
};

/** Read the request far enough to say which ghost it is about, or answer it. Never rejects. */
export async function planGhost(req: ApiRequest): Promise<GhostPlan> {
  try {
    return await plan(req);
  } catch (error) {
    return { reply: failed(error) };
  }
}

/** Answer one request. Never rejects: a failure is 400 `bad request`, as it always was. */
export async function handleGhost(ports: GhostPorts, req: ApiRequest): Promise<ApiReply> {
  try {
    const p = await plan(req);
    return "reply" in p ? p.reply : await p.run(ports);
  } catch (error) {
    return failed(error);
  }
}
