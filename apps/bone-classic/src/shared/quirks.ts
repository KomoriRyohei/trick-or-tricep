/**
 * The quirks: visible oddities of one contestant (requirements 19.4 to 19.6, 21.6). Pure data plus lookups.
 * The words live in copy/cast.ts (the skeleton) and copy/monsters.ts (the other kinds); the drawings live in client/quirkdraw.ts
 * and client/monsterdraw.ts. A contestant takes at most one quirk per zone, from the list of its own kind.
 */
import { cast } from "../copy/cast.ts";
import { monsters } from "../copy/monsters.ts";
import type { Kind } from "./kinds.ts";

export type Zone = "head" | "chest" | "arms" | "legs";
export const ZONES: readonly Zone[] = ["head", "chest", "arms", "legs"];

/** The skeleton's quirks. */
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

export const MUMMY_QUIRK_ZONES = {
  sunglasses: "head",
  "dynasty-label": "head",
  "scarab-heart": "chest",
  "wrapped-cat": "chest",
  "bare-arm": "arms",
  "resin-drip": "arms",
  "trailing-bandage": "legs",
  "toe-tag": "legs",
} as const satisfies Record<string, Zone>;

export const WEREWOLF_QUIRK_ZONES = {
  "flea-collar": "head",
  "chewed-slipper": "head",
  "shaved-abs": "chest",
  rosette: "chest",
  "moon-watch": "arms",
  "lint-roller": "arms",
  "tucked-tail": "legs",
  "stuck-razor": "legs",
} as const satisfies Record<string, Zone>;

export const MONSTER_QUIRK_ZONES = {
  "ear-jar": "head",
  "jumper-cables": "head",
  "stapled-receipt": "chest",
  "chest-zip": "chest",
  "backwards-hand": "arms",
  "loose-thread": "arms",
  "property-labels": "legs",
  "big-foot": "legs",
} as const satisfies Record<string, Zone>;

export type QuirkId = keyof typeof QUIRK_ZONES;
export type MonsterQuirkId = keyof typeof MUMMY_QUIRK_ZONES | keyof typeof WEREWOLF_QUIRK_ZONES | keyof typeof MONSTER_QUIRK_ZONES;
/** Any quirk of any kind. */
export type QuirkKey = QuirkId | MonsterQuirkId;
/** The skeleton's quirks only (the original list; tests of the skeleton use it). */
export const QUIRK_IDS = Object.keys(QUIRK_ZONES) as QuirkId[];

/** The quirks of each kind and the zone of each. */
export const KIND_QUIRK_ZONES: Record<Kind, Readonly<Record<string, Zone>>> = {
  skeleton: QUIRK_ZONES,
  mummy: MUMMY_QUIRK_ZONES,
  werewolf: WEREWOLF_QUIRK_ZONES,
  monster: MONSTER_QUIRK_ZONES,
};
const ALL_QUIRK_ZONES: Readonly<Record<string, Zone>> = { ...QUIRK_ZONES, ...MUMMY_QUIRK_ZONES, ...WEREWOLF_QUIRK_ZONES, ...MONSTER_QUIRK_ZONES };
export const ALL_QUIRK_IDS = Object.keys(ALL_QUIRK_ZONES) as QuirkKey[];
/** The quirk ids of one kind, in a fixed order. */
export const quirkIdsOf = (kind: Kind): QuirkKey[] => Object.keys(KIND_QUIRK_ZONES[kind]) as QuirkKey[];

export const PROP_IDS = ["shaker", "towel", "oil"] as const;
export type PropId = (typeof PROP_IDS)[number];
/** The props of the other kinds (only the mummy has one). */
export const MONSTER_PROP_IDS = ["canopic"] as const;
export type PropKey = PropId | (typeof MONSTER_PROP_IDS)[number];
/** The sad props a kind may bring. */
export const propsOf = (kind: Kind): readonly PropKey[] => (kind === "skeleton" ? PROP_IDS : kind === "mummy" ? MONSTER_PROP_IDS : []);

export interface Quirk {
  id: string;
  zone: Zone;
  /** Short and plain: for the judge and the text alternative. Never shown on the plate as a caption (requirements 19.30). */
  plain: string;
  /** Whole words or phrases (lower case) a shout may use to pick it up. */
  words: readonly string[];
}

export function quirkOf(id: string): Quirk {
  const t = cast.quirks[id] ?? monsters.quirks[id];
  return { id, zone: ALL_QUIRK_ZONES[id] ?? "chest", plain: t?.plain ?? "", words: t?.words ?? [] };
}

/** The quirks of a zone, for one kind (the skeleton when none is named). */
export const quirksIn = (zone: Zone, kind: Kind = "skeleton"): QuirkKey[] => quirkIdsOf(kind).filter((id) => KIND_QUIRK_ZONES[kind][id] === zone);

/** A quirk of any kind that can be drawn. */
export const isQuirkId = (v: unknown): v is QuirkKey => typeof v === "string" && Object.prototype.hasOwnProperty.call(ALL_QUIRK_ZONES, v);
/** A quirk of the mummy, the werewolf or the monster. */
export const isMonsterQuirkId = (v: unknown): v is MonsterQuirkId => isQuirkId(v) && !Object.prototype.hasOwnProperty.call(QUIRK_ZONES, v);
