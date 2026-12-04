import { validName } from "./names.ts";

/** What the address of the page asks for. Pure: the query string comes in as an argument. */
export const WORLD = "world";

/** Letters, digits and dashes, 1 to 32 characters. */
export const validArena = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9-]{1,32}$/.test(v);

/** A season of the world arena (requirements 20.10): letters, digits and dashes, 1 to 16 characters. Anything else counts as "1". */
export const DEFAULT_SEASON = "1";
export const worldSeason = (raw: unknown): string => (typeof raw === "string" && /^[A-Za-z0-9-]{1,16}$/.test(raw) ? raw : DEFAULT_SEASON);

/**
 * The key of the state of an arena: its id, except for the world, whose key has the season in it. Season "1" is `world` (the name
 * the world has always had, so deploying changes nothing); another season is `world:s<season>`, a state of its own and clean. A named
 * arena never has a season, and no arena id can contain ":" (`validArena`), so no key is another arena's.
 */
export const arenaKey = (arena: string, season?: unknown): string => {
  if (arena !== WORLD) return arena;
  const s = worldSeason(season);
  return s === DEFAULT_SEASON ? WORLD : `${WORLD}:s${s}`;
};

export interface PageParams {
  arena: string;
  world: boolean;
  /** `?me=` lets one machine be two participants. */
  me: string | null;
  /** A typed shout for tests. Always null in the world arena. */
  say: string | null;
  /** The loudness of the typed shout, 0 to 100. */
  loud: number;
  /** Milliseconds to wait before sending the typed shout (to see a late one refused). */
  wait: number;
  /** `?name=` prefills the name field. Already validated like the field; null if it fails. */
  name: string | null;
  /** The challenge: a score to beat, and who set it. */
  beat: string | null;
  by: string | null;
  /** `?pose=auto` feeds synthetic landmarks to the tag team (requirements 22.26). Always false in the world arena. */
  simpose: boolean;
  /** `&acc=0..100`: how well the synthetic athlete performs a pose. 100 when missing. */
  acc: number;
  /** `?pose=auto` was asked for in the world arena, where it is refused (the page says so on the plate). */
  simposeRefused: boolean;
}

const num = (v: string | null, fallback: number, min: number, max: number): number => {
  if (v === null || !/^\d{1,12}$/.test(v)) return fallback;
  return Math.min(max, Math.max(min, Number(v)));
};

export function readParams(search: string): PageParams {
  const q = new URLSearchParams(search);
  const arenaRaw = q.get("arena");
  const arena = validArena(arenaRaw) ? arenaRaw : WORLD;
  const world = arena === WORLD;
  const me = q.get("me");
  const say = q.get("say");
  return {
    arena,
    world,
    me: me !== null && /^[A-Za-z0-9_-]{1,64}$/.test(me) ? me : null,
    // The world belt is won by voice: a typed shout is not even tried there.
    say: !world && say !== null && say.trim() !== "" ? say.slice(0, 280) : null,
    loud: num(q.get("loud"), 50, 0, 100),
    wait: num(q.get("wait"), 0, 0, 30_000),
    name: validName(q.get("name")),
    beat: q.get("beat"),
    by: q.get("by"),
    // a simulated pose is a test: like a typed shout, it is not tried in the world arena
    simpose: !world && q.get("pose") === "auto",
    acc: num(q.get("acc"), 100, 0, 100),
    simposeRefused: world && q.get("pose") === "auto",
  };
}
