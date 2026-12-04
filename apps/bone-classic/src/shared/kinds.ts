/**
 * The kinds of contestant (requirements 21.1 to 21.3): the skeleton and three other Halloween monsters.
 * The kind of a set is a pure function of the arena id and the set index, like the contestant itself. Nothing is stored.
 */
import { fnv1a, stream } from "./seed.ts";

export const KINDS = ["skeleton", "mummy", "werewolf", "monster"] as const;
export type Kind = (typeof KINDS)[number];
export const MONSTER_KINDS = ["mummy", "werewolf", "monster"] as const;
export type MonsterKind = (typeof MONSTER_KINDS)[number];

export const isKind = (v: unknown): v is Kind => typeof v === "string" && (KINDS as readonly string[]).includes(v);

/** What the judge is told the kind is, in a few plain words (it goes into the delimited data block; at most 32 characters). */
export const KIND_PLAIN: Record<Kind, string> = {
  skeleton: "skeleton, bare bones",
  mummy: "mummy, wrapped in linen",
  werewolf: "werewolf, covered in fur",
  monster: "monster, stitched together",
};

/** The share of sets that are the skeleton. */
export const SKELETON_SHARE = 0.5;
/**
 * How far back the rule looks for the start of a run of monster sets. A run of 10,000 monster sets in a row has a chance of
 * 2 to the power of minus 10,000, so this only keeps the loop short for an arena id made on purpose.
 */
const MAX_RUN = 10_000;

const whole = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), Number.MAX_SAFE_INTEGER) : 0);

interface Draw {
  skeleton: boolean;
  /** The kind that starts a run of monster sets, 0 to 2. */
  first: number;
  /** How a monster set follows the previous monster set: by 1 or by 2 places in the list (never by 0). */
  step: 0 | 1;
}

/** Three numbers per set, from a stream of their own, so the kind never changes the contestant's own draws. */
function drawOf(arena: string, set: number): Draw {
  const r = stream(fnv1a(`${arena}|${set}|kind`));
  const a = r();
  const b = r();
  const c = r();
  return { skeleton: a < SKELETON_SHARE, first: Math.min(2, Math.floor(b * 3)), step: c < 0.5 ? 0 : 1 };
}

/**
 * The kind of set `set` in `arena` (requirements 21.1 to 21.3).
 * THE RULE, exactly: each set is the skeleton with chance 1/2, decided by a seeded draw of its own. Any other set is a monster.
 * The first monster set after a skeleton set (or set 0) takes a kind from a draw of its own; each next monster set in a row takes the kind
 * 1 or 2 places further on in the list mummy, werewolf, monster (wrapping round), so it is NEVER the kind of the set before it.
 * Nothing treats a visitor's first entry in a special way: whatever set the clock says is on stage when the preface ends is the one shown.
 */
export function kindFor(arena: string, set: number): Kind {
  const id = String(arena);
  const n = whole(set);
  if (drawOf(id, n).skeleton) return "skeleton";
  let start = n;
  for (let i = 0; i < MAX_RUN && start > 0 && !drawOf(id, start - 1).skeleton; i++) start--;
  let k = drawOf(id, start).first;
  for (let m = start + 1; m <= n; m++) k = (k + 1 + drawOf(id, m).step) % 3;
  return MONSTER_KINDS[k]!;
}
