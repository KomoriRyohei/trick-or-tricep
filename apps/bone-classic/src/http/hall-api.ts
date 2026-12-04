/**
 * The hall's request logic with no HTTP server in it (requirements 23): (method, path, query, body) in, (status, json) out. The Node
 * server and the edge Worker both call it. A bad contest id, a bad value or an extra key in a body is answered here, before any
 * object is woken. Bodies carry words and numbers only: an id, a name, a costume, a key.
 */
import type { Contest, Reply } from "../game/contest.ts";
import { validContest, validPlace, validToken } from "../shared/contest.ts";
import { isKind } from "../shared/kinds.ts";
import { parsePose } from "../shared/posedata.ts";
import { MAX_BODY_CHARS, type ApiRequest } from "./api.ts";

export const HALL_PREFIX = "/api/hall/";
const MAX_TEXT_CHARS = 400;

/** `contest` names the object on the edge (`contest:<id>`). */
export type HallPlan = { reply: Reply } | { contest: string; run: (contest: Contest) => Promise<Reply> };

const json = (status: number, body: unknown): Reply => ({ status, body });
const bad = (): Reply => json(400, { error: "bad request" });

async function readJson(req: ApiRequest, allowed: readonly string[]): Promise<Record<string, unknown> | null> {
  const text = await req.body();
  if (text === null || text.length > MAX_BODY_CHARS) return null;
  const body: unknown = JSON.parse(text || "{}");
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  // Any other key is refused: no score, no audio, no picture can ride along.
  return Object.keys(body).every((k) => allowed.includes(k)) ? (body as Record<string, unknown>) : null;
}

const optName = (v: unknown): boolean => v === undefined || (typeof v === "string" && v.length <= 80);

async function plan(req: ApiRequest): Promise<HallPlan> {
  const { method, path, query } = req;
  if (!path.startsWith(HALL_PREFIX)) return { reply: json(404, { error: "not found" }) };
  const c = query.get("c");
  if (!validContest(c)) return { reply: json(400, { error: "bad contest" }) };
  const contest = c;
  const on = (run: (x: Contest) => Promise<Reply>): HallPlan => ({ contest, run });
  const route = path.slice(HALL_PREFIX.length);

  if (method === "GET" && route === "state") {
    const me = query.get("me");
    if (!validToken(me)) return { reply: bad() };
    // a seat's favourite rides on its state request (25.7): a place's number (0 to 4), or `none`; anything else leaves it as it was
    const raw = query.get("fav");
    const fav = raw === "none" ? null : raw !== null && /^[0-9]$/.test(raw) && validPlace(Number(raw)) ? Number(raw) : undefined;
    return on((x) => x.state({ me, ...(fav === undefined ? {} : { fav }) }));
  }
  if (method !== "POST") return { reply: json(404, { error: "not found" }) };

  if (route === "join") {
    const b = await readJson(req, ["me", "role", "name"]);
    if (!b || !validToken(b.me) || (b.role !== "stage" && b.role !== "seat") || !optName(b.name)) return { reply: bad() };
    const role = b.role;
    const me = b.me;
    const name = b.name as string | undefined;
    return on((x) => x.join({ me, role, ...(name === undefined ? {} : { name }) }));
  }

  if (route === "step") {
    const b = await readJson(req, ["me", "key", "kind", "place", "name", "simulated"]);
    if (!b || !validToken(b.me) || !validToken(b.key) || !isKind(b.kind) || !optName(b.name)) return { reply: bad() };
    if (b.place !== undefined && !validPlace(b.place)) return { reply: bad() };
    if (b.simulated !== undefined && typeof b.simulated !== "boolean") return { reply: bad() };
    const step = {
      me: b.me,
      key: b.key,
      kind: b.kind as string,
      ...(b.place === undefined ? {} : { place: b.place as number }),
      ...(b.name === undefined ? {} : { name: b.name as string }),
      ...(b.simulated === true ? { simulated: true } : {}),
    };
    return on((x) => x.step(step));
  }

  if (route === "beat") {
    // the pose score is a number and nothing else about the athlete (23.23, 23.36); anything but a finite number is ignored, not refused
    const b = await readJson(req, ["me", "pose", "joints"]);
    if (!b || !validToken(b.me)) return { reply: bad() };
    const me = b.me;
    const pose = typeof b.pose === "number" && Number.isFinite(b.pose) ? Math.min(100, Math.max(0, Math.round(b.pose))) : undefined;
    // the joint numbers: validated and clamped here; a shape that is not exactly the wire shape is dropped, not refused (23.31)
    const joints = parsePose(b.joints) ?? undefined;
    return on((x) => x.beat({ me, ...(pose === undefined ? {} : { pose }), ...(joints === undefined ? {} : { joints }) }));
  }

  if (route === "leave" || route === "start") {
    const b = await readJson(req, ["me"]);
    if (!b || !validToken(b.me)) return { reply: bad() };
    const me = b.me;
    return on((x) => (route === "leave" ? x.leave({ me }) : x.start({ me })));
  }

  if (route === "cheer") {
    const b = await readJson(req, ["me", "key", "place", "fence", "text", "loud", "name", "typed"]);
    if (!b || !validToken(b.me) || !validToken(b.key) || !validPlace(b.place) || !optName(b.name)) return { reply: bad() };
    if (typeof b.fence !== "number" || !Number.isInteger(b.fence) || b.fence < 0 || b.fence > 1_000_000_000) return { reply: bad() };
    if (typeof b.text !== "string" || b.text.length > MAX_TEXT_CHARS) return { reply: bad() };
    if (b.loud !== undefined && typeof b.loud !== "number") return { reply: bad() };
    if (b.typed !== undefined && typeof b.typed !== "boolean") return { reply: bad() };
    const cheer = {
      me: b.me,
      key: b.key,
      place: b.place as number,
      fence: b.fence,
      text: b.text,
      loud: typeof b.loud === "number" ? b.loud : 0,
      ...(b.name === undefined ? {} : { name: b.name as string }),
      ...(b.typed === true ? { typed: true } : {}),
    };
    return on((x) => x.cheer(cheer));
  }

  return { reply: json(404, { error: "not found" }) };
}

const failed = (error: unknown): Reply => {
  console.error(error instanceof Error ? error.message : error);
  return bad();
};

/** Read the request far enough to say which contest it is about, or answer it. Never rejects. */
export async function planHall(req: ApiRequest): Promise<HallPlan> {
  try {
    return await plan(req);
  } catch (error) {
    return { reply: failed(error) };
  }
}

/** Answer one request with this contest. Never rejects. */
export async function handleHall(contestFor: (id: string) => Contest, req: ApiRequest): Promise<Reply> {
  try {
    const p = await plan(req);
    return "reply" in p ? p.reply : await p.run(contestFor(p.contest));
  } catch (error) {
    return failed(error);
  }
}
