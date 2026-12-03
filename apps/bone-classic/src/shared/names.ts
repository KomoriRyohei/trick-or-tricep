import { isBlocked } from "./moderation.ts";

/** The name field is the only text input of the page. A name is a label, never an account. */
export const MAX_NAME = 20;

/** A small stable number from an id (FNV-1a), for "Skeleton #<number>". */
export function seatNumber(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 999) + 1;
}

/** "Skeleton #<number>". The word list reads digits as look-alike letters, so a rare number spells a listed stem: step to the next number then. */
export function defaultName(id: string): string {
  let n = seatNumber(id);
  for (let i = 0; i < 999 && isBlocked(`Skeleton #${n}`); i++) n = (n % 999) + 1;
  return `Skeleton #${n}`;
}

/**
 * What a name field accepts: letters, digits, spaces and a few marks, at most 20 characters, not on the word list.
 * `null` when nothing usable is left. The field and `?name=` in the address use this one rule.
 */
export function validName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const kept = raw.replace(/[^\p{L}\p{N} _.'#-]/gu, "").replace(/\s+/g, " ").trim();
  const cut = [...kept].slice(0, MAX_NAME).join("").trim();
  return cut === "" || isBlocked(cut) ? null : cut;
}

/** The name to show: the valid one, or "Skeleton #<number>". */
export const cleanName = (raw: unknown, id: string): string => validName(raw) ?? defaultName(id);
