/**
 * The contestant of a set (requirements 19.1 to 19.5, 21). A pure function of the arena id and the set index: nothing is stored,
 * and the page and the server make the same one from the same clock. Everything random comes from one seeded stream read in a
 * fixed order, so adding a choice at the END of `contestantFor` never changes the earlier ones. The kind (skeleton, mummy,
 * werewolf, monster) comes from a stream of its own (shared/kinds.ts); a skeleton set is made exactly as it was before the kinds.
 */
import { cast } from "../copy/cast.ts";
import { monsters } from "../copy/monsters.ts";
import { kindFor, type Kind } from "./kinds.ts";
import { setIndexAt } from "./poses.ts";
import { fnv1a, stream } from "./seed.ts";
import { QUIRK_IDS, ZONES, propsOf, quirkOf, quirksIn, type PropKey, type QuirkKey } from "./quirks.ts";

export { fnv1a };

export interface Contestant {
  arena: string;
  set: number;
  seed: number;
  /** The kind: the skeleton or one of the other monsters (requirements 21). */
  kind: Kind;
  /** 1 to 99. */
  number: number;
  name: string;
  /** One deadpan line of how they died or who they were. */
  death: string;
  /** The number card is pinned to the pelvis or held in a hand. */
  card: "pinned" | "held";
  /** 2 or 3 distinct quirks of the kind, each from a different zone. */
  quirks: QuirkKey[];
  prop: PropKey | null;
  /** Chooses the smug line of each pose. */
  voice: number;
  /** 0 to 999. Makes individuals of one kind differ: the wrapping pattern, the fur, which limbs do not match. */
  variant: number;
}

const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length]!;
const whole = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

function skeletonName(r: () => number): string {
  const form = r();
  if (form < 0.34) return `${pick(r, cast.titles)} ${pick(r, cast.nicks)} of ${pick(r, cast.places)}`;
  if (form < 0.67) return `${pick(r, cast.given)} '${"The " + pick(r, cast.bones)}' ${pick(r, cast.surnames)}`;
  return `${pick(r, cast.titles)} ${pick(r, cast.given)} ${pick(r, cast.surnames)}`;
}

/** "Ankh-af-Glutes", "Scribe Nubka the Well-Preserved". */
function mummyName(r: () => number): string {
  const m = monsters.mummy;
  if (r() < 0.5) return `${pick(r, m.pre)}-${pick(r, m.mid)}-${pick(r, m.gym)}`;
  return `${pick(r, m.ranks)} ${pick(r, m.stems)} the ${pick(r, m.epithets)}`;
}

/** "Baron Lupin of the Moor", "Fenella 'Howler' Fangbourne". */
function werewolfName(r: () => number): string {
  const m = monsters.werewolf;
  const form = r();
  if (form < 0.34) return `${pick(r, m.titles)} ${pick(r, m.lupine)} of ${pick(r, m.places)}`;
  if (form < 0.67) return `${pick(r, m.given)} '${pick(r, m.nicks)}' ${pick(r, m.surnames)}`;
  return `${pick(r, m.titles)} ${pick(r, m.given)} ${pick(r, m.surnames)}`;
}

/** "Adam 'Odd Arms' Unit 7", "Cora of Nine Parts", "Professor Spare Parts Mk 9". */
function monsterName(r: () => number): string {
  const m = monsters.monster;
  const form = r();
  if (form < 0.34) return `${pick(r, m.given)} '${pick(r, m.nicks)}' Unit ${1 + Math.floor(r() * 9)}`;
  if (form < 0.67) return `${pick(r, m.given)} of ${pick(r, m.counts)} Parts`;
  return `${pick(r, m.ranks)} ${pick(r, m.nicks)} Mk ${1 + Math.floor(r() * 9)}`;
}

const NAMERS: Record<Kind, (r: () => number) => string> = { skeleton: skeletonName, mummy: mummyName, werewolf: werewolfName, monster: monsterName };

/** One deadpan line of origin or cause of death, of the kind. */
export const deathsOf = (kind: Kind): readonly string[] => (kind === "skeleton" ? cast.deaths : monsters[kind].deaths);

/** The contestant of set `set` in `arena`. Any input gives a contestant. */
export function contestantFor(arena: string, set: number): Contestant {
  const id = String(arena);
  const n = whole(set);
  return makeContestant(id, n, kindFor(id, n), `${id}|${n}`);
}

/**
 * A contestant of a GIVEN kind, from a seed text (requirements 22.4, 22.5). `contestantFor` is this with the kind of the set and the
 * seed of the set, so the contestants of the sets are exactly what they were. The tag team uses another seed text for the player's
 * monster and for the rivals. The same arguments always give the same contestant.
 */
export function makeContestant(arena: string, set: number, kind: Kind, seedText: string): Contestant {
  const id = String(arena);
  const n = whole(set);
  const seed = fnv1a(seedText);
  const r = stream(seed);

  const number = 1 + Math.floor(r() * 99);
  const name = NAMERS[kind](r);
  const death = pick(r, deathsOf(kind));
  const card = r() < 0.5 ? "pinned" : "held";

  // the zones in a seeded order; the first two or three give one quirk each, so no two quirks share a zone
  const zones = [...ZONES];
  for (let i = zones.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [zones[i], zones[j]] = [zones[j]!, zones[i]!];
  }
  const count = r() < 0.5 ? 2 : 3;
  const quirks = zones.slice(0, count).map((z) => pick(r, quirksIn(z, kind)));

  const propRoll = r();
  const props = propsOf(kind);
  // the stream is read the same way for every kind: a kind with no props still draws the number
  const propDraw = r();
  const prop = propRoll < 0.4 && props.length > 0 ? props[Math.floor(propDraw * props.length) % props.length]! : null;
  const voice = Math.floor(r() * 1000);
  const variant = Math.floor(r() * 1000);
  return { arena: id, set: n, seed, kind, number, name, death, card, quirks, prop, voice, variant };
}

/** The contestant on stage at server time `t`. */
export const contestantAt = (arena: string, t: number): Contestant => contestantFor(arena, setIndexAt(t));

/** The smug line of a pose for this contestant: stable, and the same for everyone. An unknown pose uses the first pose's lines. */
export function smugFor(c: Pick<Contestant, "voice"> & { kind?: Kind }, poseId: string): string {
  const table = c.kind === undefined || c.kind === "skeleton" ? cast.smug : monsters[c.kind].smug;
  const lines = table[poseId] ?? table["front-double-biceps"]!;
  return lines[c.voice % lines.length]!;
}

/** What the judge is told about the contestant (requirements 19.17, 21.12). */
export interface Facts {
  kind: Kind;
  number: number;
  name: string;
  quirks: string[];
  smug: string;
}

export function judgeFacts(c: Contestant, poseId: string): Facts {
  return { kind: c.kind, number: c.number, name: c.name, quirks: c.quirks.map((q) => quirkOf(q).plain), smug: smugFor(c, poseId) };
}

/** A short stable key of the facts, for the judge's cache (requirements 19.20, 21.14). The kind is part of it. */
export const factsKey = (f: Facts): string => fnv1a(`${f.kind}|${f.number}|${f.name}|${f.quirks.join(";")}|${f.smug}`).toString(16).padStart(8, "0");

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
  quirk: QuirkKey | null;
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
  let quirk: QuirkKey | null = null;
  for (const q of c.quirks) {
    if (quirkOf(q).words.some((w) => t.includes(` ${w} `) || t.includes(` ${w}s `))) {
      quirk = q;
      break;
    }
  }
  return { number, quirk };
}

export { QUIRK_IDS };
