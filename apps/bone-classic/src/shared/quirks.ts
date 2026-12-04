/**
 * The quirks: visible oddities of one contestant (requirements 19.4 to 19.6). Pure data plus lookups.
 * The words live in copy/cast.ts; the drawings live in client/quirkdraw.ts. A contestant takes at most one quirk per zone.
 */
import { cast } from "../copy/cast.ts";

export type Zone = "head" | "chest" | "arms" | "legs";
export const ZONES: readonly Zone[] = ["head", "chest", "arms", "legs"];

export const QUIRK_ZONES = {
  "taped-skull": "head",
  "gold-tooth": "head",
  "tiny-wig": "head",
  monocle: "head",
  "extra-rib": "chest",
  pacemaker: "chest",
  spoon: "chest",
  medal: "chest",
  "birds-nest": "chest",
  "bow-tie": "chest",
  "missing-finger": "arms",
  "uneven-arms": "arms",
  "dog-femur": "legs",
  "peg-leg": "legs",
  "tan-line": "legs",
  "baggy-trunks": "legs",
} as const satisfies Record<string, Zone>;

export type QuirkId = keyof typeof QUIRK_ZONES;
export const QUIRK_IDS = Object.keys(QUIRK_ZONES) as QuirkId[];

export const PROP_IDS = ["shaker", "towel", "oil"] as const;
export type PropId = (typeof PROP_IDS)[number];

export interface Quirk {
  id: QuirkId;
  zone: Zone;
  /** Short and plain: for the judge and the text alternative. Never shown on the plate as a caption (requirements 19.30). */
  plain: string;
  /** Whole words or phrases (lower case) a shout may use to pick it up. */
  words: readonly string[];
}

export function quirkOf(id: QuirkId): Quirk {
  const t = cast.quirks[id]!;
  return { id, zone: QUIRK_ZONES[id], plain: t.plain, words: t.words };
}

export const quirksIn = (zone: Zone): QuirkId[] => QUIRK_IDS.filter((id) => QUIRK_ZONES[id] === zone);

export const isQuirkId = (v: unknown): v is QuirkId => typeof v === "string" && Object.prototype.hasOwnProperty.call(QUIRK_ZONES, v);
