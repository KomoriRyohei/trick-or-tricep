/**
 * The hall of five (requirements 22.4 to 22.6): the player's monster and four rivals. Pure and stored nowhere: the page and the
 * server make the same ones from the same arguments. The player's monster is a function of the arena, the player's id, the kind
 * the player chose and the set; the rivals are a function of the arena, the kind and the set only (the same for everyone).
 */
import { makeContestant, type Contestant } from "./contestant.ts";
import { KINDS, isKind, type Kind } from "./kinds.ts";

export interface Hall {
  player: Contestant;
  /** Four rivals: one of each of the three other kinds, and one more of the player's own kind. */
  rivals: Contestant[];
}

const whole = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

/** The player's monster: made like a contestant, from a seed of its own. */
export function playerMonster(arena: string, me: string, kind: Kind, set: number): Contestant {
  const k: Kind = isKind(kind) ? kind : "skeleton";
  const n = whole(set);
  return makeContestant(String(arena), n, k, `${arena}|tag|player|${me}|${k}|${n}`);
}

/** The five. Entry numbers are 1 to 99 and all different, so every number card says who is who. */
export function hallOf(arena: string, me: string, kind: Kind, set: number): Hall {
  const k: Kind = isKind(kind) ? kind : "skeleton";
  const n = whole(set);
  const player = playerMonster(arena, me, k, n);
  const kinds: Kind[] = [...KINDS.filter((x) => x !== k), k];
  const used = new Set<number>([player.number]);
  const rivals = kinds.map((rk, i) => {
    const c = makeContestant(String(arena), n, rk, `${arena}|tag|rival|${n}|${i}|${rk}`);
    let number = c.number;
    while (used.has(number)) number = (number % 99) + 1;
    used.add(number);
    return number === c.number ? c : { ...c, number };
  });
  return { player, rivals };
}

export interface Box {
  /** Fractions of the show area (its left, top, width and height), 0 to 1. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  /** True when the five stand in a row with the player in the middle; false for the phone's layout. */
  row: boolean;
  player: Box;
  rivals: Box[];
}

/** The window width from which the five stand in a row (the same as the page's wide layout). */
export const WIDE_FROM = 900;

/**
 * Where the five stand. On a phone the player's monster is large in the middle of the plate and the four rivals stand smaller along
 * the back, each with its number card. On a wide screen the five stand in a row, the player's in the middle and the largest.
 */
export function layoutFor(width: number): Layout {
  const row = typeof width === "number" && Number.isFinite(width) && width >= WIDE_FROM;
  if (row) {
    const rival = (x: number): Box => ({ x, y: 0.3, w: 0.16, h: 0.66 });
    return { row, player: { x: 0.37, y: 0.02, w: 0.26, h: 0.94 }, rivals: [rival(0.01), rival(0.19), rival(0.65), rival(0.83)] };
  }
  // the rivals' row ends at 0.29 and the player's box starts at 0.36: nothing of the row (captions included) reaches the player
  const rival = (i: number): Box => ({ x: 0.01 + i * 0.25, y: 0.01, w: 0.23, h: 0.28 });
  return { row, player: { x: 0.17, y: 0.36, w: 0.66, h: 0.62 }, rivals: [0, 1, 2, 3].map(rival) };
}
