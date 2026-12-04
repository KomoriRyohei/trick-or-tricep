/**
 * Bone Classic's request logic with no HTTP server in it: (method, path, query, body) in, (status, json) out.
 * The Node server (`server.ts`) and the edge Worker (`apps/edge`) both call it. What differs between them (where the state
 * lives, whether there is an AI) is behind `Arena`.
 *
 * The server receives words and numbers only: an id, a name, the recognised text, a loudness number. Any other key in a body is
 * refused. Every request names its arena (`?arena=<id>`, default `world`); a bad arena or body is answered here, before any
 * object is woken. A typed shout and the judge preview are not allowed in the `world` arena, and are refused here too.
 */
import type { Arena, Reply, ShoutBody, TakeBody } from "../game/arena.ts";
import { isTagPose } from "../shared/angles.ts";
import { isKind } from "../shared/kinds.ts";
import { POSES } from "../shared/poses.ts";
import { validArena, WORLD } from "../shared/params.ts";

export type ApiReply = Reply;

export interface ApiRequest {
  method: string;
  /** The pathname without the query. */
  path: string;
  query: URLSearchParams;
  /** The body as text, or `null` if it is too large. Only the routes that need a body call it. */
  body(): Promise<string | null>;
}

/** `arena` names the object on the edge (`arena:<id>`). */
export type BonePlan = { reply: ApiReply } | { arena: string; world: boolean; run: (arena: Arena) => Promise<ApiReply> };

export const MAX_BODY_CHARS = 4096;
const MAX_TEXT_CHARS = 400;

const json = (status: number, body: unknown): ApiReply => ({ status, body });
const bad = (): ApiReply => json(400, { error: "bad request" });
const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

async function readJson(req: ApiRequest, allowed: readonly string[]): Promise<Record<string, unknown> | null> {
  const text = await req.body();
  if (text === null || text.length > MAX_BODY_CHARS) return null;
  const body: unknown = JSON.parse(text || "{}");
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  // Extra keys are refused, a claimed score among them: the server works out the score itself.
  return Object.keys(body).every((k) => allowed.includes(k)) ? (body as Record<string, unknown>) : null;
}

async function plan(req: ApiRequest): Promise<BonePlan> {
  const { method, path, query } = req;
  if (!path.startsWith("/api/")) return { reply: json(404, { error: "not found" }) };

  const arenaRaw = query.get("arena") ?? WORLD;
  if (!validArena(arenaRaw)) return { reply: json(400, { error: "bad arena" }) };
  const arena = arenaRaw;
  const world = arena === WORLD;
  const on = (run: (a: Arena) => Promise<ApiReply>): BonePlan => ({ arena, world, run });

  if (method === "GET" && path === "/api/state") {
    const me = query.get("me");
    const seat = query.get("seat");
    if (!isId(me) || (seat !== null && !isId(seat))) return { reply: bad() };
    return on((a) => a.state({ me, seat }));
  }

  if (method !== "POST") return { reply: json(404, { error: "not found" }) };

  if (path === "/api/take") {
    const body = await readJson(req, ["me", "seat", "key", "name"]);
    if (!body || !isId(body.me) || !isId(body.seat) || !isId(body.key)) return { reply: bad() };
    if (body.name !== undefined && (typeof body.name !== "string" || body.name.length > 80)) return { reply: bad() };
    const take: TakeBody = { me: body.me, seat: body.seat, key: body.key, ...(body.name === undefined ? {} : { name: body.name as string }) };
    return on((a) => a.take(take));
  }

  if (path === "/api/shout") {
    const body = await readJson(req, ["me", "seat", "key", "fence", "text", "loud", "name", "typed", "tag", "pose", "simpose"]);
    if (!body || !isId(body.me) || !isId(body.seat) || !isId(body.key)) return { reply: bad() };
    if (typeof body.fence !== "number" || !Number.isInteger(body.fence) || body.fence < 0 || body.fence > 1_000_000_000) return { reply: bad() };
    if (typeof body.text !== "string" || body.text.length > MAX_TEXT_CHARS) return { reply: bad() };
    if (body.loud !== undefined && typeof body.loud !== "number") return { reply: bad() };
    if (body.name !== undefined && (typeof body.name !== "string" || body.name.length > 80)) return { reply: bad() };
    if (body.typed !== undefined && typeof body.typed !== "boolean") return { reply: bad() };
    // The server cannot prove a voice. What it can do is keep honest tests out of the world arena.
    if (body.typed === true && world) return { reply: json(403, { error: "typed-not-allowed" }) };
    // The tag team (requirements 22): the kind the player chose, the set and the pose just called, so that the judge is told the
    // player's monster (which the server makes itself: nothing about it comes from the page but these three small values).
    let tag: ShoutBody["tag"];
    if (body.tag !== undefined) {
      const t = body.tag as Record<string, unknown> | null;
      if (typeof t !== "object" || t === null || Array.isArray(t) || !Object.keys(t).every((k) => k === "kind" || k === "set" || k === "pose")) return { reply: bad() };
      if (!isKind(t.kind) || typeof t.set !== "number" || !Number.isInteger(t.set) || t.set < 0 || t.set > 1_000_000_000 || !isTagPose(t.pose)) return { reply: bad() };
      tag = { kind: t.kind, set: t.set, pose: t.pose };
    }
    if (body.simpose !== undefined && typeof body.simpose !== "boolean") return { reply: bad() };
    // like a typed shout, a simulated pose is a test: refused in the world arena
    if (body.simpose === true && world) return { reply: json(403, { error: "simulated-pose-not-allowed" }) };
    // a pose SCORE is a number from 0 to 100. Anything else is ignored, not refused, and it decides nothing the server keeps.
    const poseScore = typeof body.pose === "number" && Number.isFinite(body.pose) ? Math.min(100, Math.max(0, Math.round(body.pose))) : undefined;
    const shout: ShoutBody = {
      me: body.me,
      seat: body.seat,
      key: body.key,
      fence: body.fence,
      text: body.text,
      loud: typeof body.loud === "number" ? body.loud : 0,
      ...(body.name === undefined ? {} : { name: body.name as string }),
      ...(body.typed === true ? { typed: true } : {}),
      ...(tag === undefined ? {} : { tag }),
      ...(poseScore === undefined ? {} : { pose: poseScore }),
      ...(body.simpose === true ? { simpose: true } : {}),
    };
    return on((a) => a.shout(shout));
  }

  if (path === "/api/cheer") {
    const body = await readJson(req, ["me"]);
    if (!body || !isId(body.me)) return { reply: bad() };
    const me = body.me;
    return on((a) => a.cheer(me));
  }

  if (path === "/api/judge-preview") {
    if (world) return { reply: json(404, { error: "not found" }) };
    const body = await readJson(req, ["text", "pose", "set", "of"]);
    if (!body || typeof body.text !== "string" || body.text.length > MAX_TEXT_CHARS) return { reply: bad() };
    if (body.pose !== undefined && !POSES.some((p) => p.id === body.pose)) return { reply: bad() };
    // which contestant to judge for (the eval fixes one): a whole set number and an arena id
    if (body.set !== undefined && (typeof body.set !== "number" || !Number.isInteger(body.set) || body.set < 0 || body.set > 1_000_000_000)) return { reply: bad() };
    if (body.of !== undefined && !validArena(body.of)) return { reply: bad() };
    const text = body.text;
    const pose = body.pose as string | undefined;
    const set = body.set as number | undefined;
    const of = body.of as string | undefined;
    return on((a) => a.preview({ text, ...(pose === undefined ? {} : { pose }), ...(set === undefined ? {} : { set }), ...(of === undefined ? {} : { of }) }));
  }

  return { reply: json(404, { error: "not found" }) };
}

const failed = (error: unknown): ApiReply => {
  console.error(error instanceof Error ? error.message : error);
  return bad();
};

/** Read the request far enough to say which arena it is about, or answer it. Never rejects. */
export async function planBone(req: ApiRequest): Promise<BonePlan> {
  try {
    return await plan(req);
  } catch (error) {
    return { reply: failed(error) };
  }
}

/** Answer one request with this arena. Never rejects. */
export async function handleBone(arenaFor: (id: string) => Arena, req: ApiRequest): Promise<ApiReply> {
  try {
    const p = await plan(req);
    return "reply" in p ? p.reply : await p.run(arenaFor(p.arena));
  } catch (error) {
    return failed(error);
  }
}
