/**
 * The contestant of a set (requirements 19.1 to 19.5). A pure function of the arena id and the set index: nothing is stored,
 * and the page and the server make the same one from the same clock. Everything random comes from one seeded stream read in a
 * fixed order, so adding a choice at the END of `contestantFor` never changes the earlier ones.
 */
import { cast } from "../copy/cast.ts";
import { setIndexAt } from "./poses.ts";
import { PROP_IDS, QUIRK_IDS, ZONES, quirkOf, quirksIn, type PropId, type QuirkId } from "./quirks.ts";

export interface Contestant {
  arena: string;
  set: number;
  seed: number;
  /** 1 to 99. */
  number: number;
  name: string;
  /** One deadpan line of how they died or who they were. */
  death: string;
  /** The number card is pinned to the pelvis or held in a hand. */
  card: "pinned" | "held";
  /** 2 or 3 distinct quirks, each from a different zone. */
  quirks: QuirkId[];
  prop: PropId | null;
  /** Chooses the smug line of each pose. */
  voice: number;
}

/** FNV-1a over UTF-16 code units, 32 bits. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small seeded stream of numbers in [0, 1). */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length]!;
const whole = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

function nameOf(r: () => number): string {
  const form = r();
  if (form < 0.34) return `${pick(r, cast.titles)} ${pick(r, cast.nicks)} of ${pick(r, cast.places)}`;
  if (form < 0.67) return `${pick(r, cast.given)} '${"The " + pick(r, cast.bones)}' ${pick(r, cast.surnames)}`;
  return `${pick(r, cast.titles)} ${pick(r, cast.given)} ${pick(r, cast.surnames)}`;
}

/** The contestant of set `set` in `arena`. Any input gives a contestant. */
export function contestantFor(arena: string, set: number): Contestant {
  const id = String(arena);
  const n = whole(set);
  const seed = fnv1a(`${id}|${n}`);
  const r = stream(seed);

  const number = 1 + Math.floor(r() * 99);
  const name = nameOf(r);
  const death = pick(r, cast.deaths);
  const card = r() < 0.5 ? "pinned" : "held";

  // the zones in a seeded order; the first two or three give one quirk each, so no two quirks share a zone
  const zones = [...ZONES];
  for (let i = zones.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [zones[i], zones[j]] = [zones[j]!, zones[i]!];
  }
  const count = r() < 0.5 ? 2 : 3;
  const quirks = zones.slice(0, count).map((z) => pick(r, quirksIn(z)));

  const propRoll = r();
  const propPick = pick(r, PROP_IDS);
  const prop = propRoll < 0.4 ? propPick : null;
  const voice = Math.floor(r() * 1000);
  return { arena: id, set: n, seed, number, name, death, card, quirks, prop, voice };
}

/** The contestant on stage at server time `t`. */
export const contestantAt = (arena: string, t: number): Contestant => contestantFor(arena, setIndexAt(t));

/** The smug line of a pose for this contestant: stable, and the same for everyone. An unknown pose uses the first pose's lines. */
export function smugFor(c: Pick<Contestant, "voice">, poseId: string): string {
  const lines = cast.smug[poseId] ?? cast.smug["front-double-biceps"]!;
  return lines[c.voice % lines.length]!;
}

/** What the judge is told about the contestant (requirements 19.17). */
export interface Facts {
  number: number;
  name: string;
  quirks: string[];
  smug: string;
}

export function judgeFacts(c: Contestant, poseId: string): Facts {
  return { number: c.number, name: c.name, quirks: c.quirks.map((q) => quirkOf(q).plain), smug: smugFor(c, poseId) };
}

/** A short stable key of the facts, for the judge's cache (requirements 19.20). */
export const factsKey = (f: Facts): string => fnv1a(`${f.number}|${f.name}|${f.quirks.join(";")}|${f.smug}`).toString(16).padStart(8, "0");

// ---- picking up the contestant in a shout (the house judge; the AI does it by reading) ---------------------------------
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const CUES = ["number", "entry", "contestant"];

/** An entry number in words: "thirteen", "twenty one", "twenty-one". */
export function numberWords(n: number): string[] {
  const k = whole(n);
  if (k < 20) return [ONES[k]!];
  const tens = TENS[Math.floor(k / 10)]!;
  const ones = k % 10;
  return ones === 0 ? [tens] : [`${tens} ${ONES[ones]}`, `${tens}-${ONES[ones]}`];
}

export interface Pickup {
  number: boolean;
  quirk: QuirkId | null;
}

/**
 * Does the shout pick up the contestant? `text` is already plain (lower case, letters, digits, apostrophes, hyphens, single spaces).
 * The number counts as digits anywhere, or as words right after "number", "entry" or "contestant" ("no one" is not number one).
 * A quirk counts when one of its words appears as a whole word (a trailing "s" is allowed).
 */
export function findPickup(text: string, c: Pick<Contestant, "number" | "quirks">): Pickup {
  const t = ` ${text} `;
  let number = t.includes(` ${c.number} `);
  if (!number) number = numberWords(c.number).some((w) => CUES.some((cue) => t.includes(` ${cue} ${w} `)));
  let quirk: QuirkId | null = null;
  for (const q of c.quirks) {
    if (quirkOf(q).words.some((w) => t.includes(` ${w} `) || t.includes(` ${w}s `))) {
      quirk = q;
      break;
    }
  }
  return { number, quirk };
}

export { QUIRK_IDS };
