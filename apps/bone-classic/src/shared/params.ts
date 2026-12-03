import { validName } from "./names.ts";

/** What the address of the page asks for. Pure: the query string comes in as an argument. */
export const WORLD = "world";

/** Letters, digits and dashes, 1 to 32 characters. */
export const validArena = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9-]{1,32}$/.test(v);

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
  };
}
