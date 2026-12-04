/**
 * The crowd's reaction to a call, BEFORE the number appears (requirements 22.11, 22.12). Pure: the band comes from the three parts
 * the AI judge gave (bite of 45, form of 15, fit of 10), and the timeline from the time since the reaction began.
 *
 *   applaud  a strong call: the jaws clack and the rattle rises
 *   laugh    in between: a wry laugh, two short bursts
 *   cough    a weak call: dead silence, then one cough
 *   silence  a shout that was moderated or was not a call: nothing, and one skull turns away
 */
export type Band = "applaud" | "laugh" | "cough" | "silence";
/** From the weakest to the strongest of the three bands that a shown call can get. */
export const BANDS: readonly Band[] = ["cough", "laugh", "applaud"];
/** How long the reaction lasts before the score counts up. */
export const CROWD_MS = 1200;
/** The strength of a call at which the crowd changes its mind. */
export const LAUGH_FROM = 0.3;
export const APPLAUD_FROM = 0.6;

export interface Parts3 {
  bite: number;
  form: number;
  fit: number;
}

const part = (v: unknown, max: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v / max)) : 0);

/** How strong the call was, 0 to 1: bite counts most. Anything that is not a number counts as 0. Never decreases when a part rises. */
export function strength(parts: unknown): number {
  const p = typeof parts === "object" && parts !== null ? (parts as Record<string, unknown>) : {};
  return 0.6 * part(p.bite, 45) + 0.2 * part(p.form, 15) + 0.2 * part(p.fit, 10);
}

/**
 * The band of a call. A shout that was moderated or was not a call gets `silence`, whatever its parts were: the crowd did not
 * hear it. Otherwise the band rises with the strength.
 */
export function crowdBand(parts: unknown, silent: boolean = false): Band {
  if (silent) return "silence";
  const s = strength(parts);
  return s >= APPLAUD_FROM ? "applaud" : s >= LAUGH_FROM ? "laugh" : "cough";
}

export interface CrowdLook {
  /** How open the jaws are, 0 to 1. */
  jaws: number;
  /** How hard the skulls rattle, 0 to 1. */
  rattle: number;
  /** One skull has turned away. */
  turned: boolean;
  /** The reaction is over and the score may count up. */
  done: boolean;
}

const REST: CrowdLook = { jaws: 0, rattle: 0, turned: false, done: true };

/**
 * What the crowd looks like `sinceMs` after the reaction began. With reduced motion the same fact is a steady form for the whole
 * time (jaws held open for a cheer, half open for a laugh, closed for a cough, one skull turned for silence) and nothing moves.
 */
export function crowdAt(band: Band, sinceMs: number, reduced: boolean = false): CrowdLook {
  const t = typeof sinceMs === "number" && Number.isFinite(sinceMs) ? sinceMs : 0;
  if (t < 0) return { jaws: 0, rattle: 0, turned: false, done: false };
  if (t >= CROWD_MS) return REST;
  const k = t / CROWD_MS;
  if (reduced) {
    return { jaws: band === "applaud" ? 1 : band === "laugh" ? 0.5 : 0, rattle: 0, turned: band === "silence", done: false };
  }
  switch (band) {
    case "applaud":
      // a clack every 150 ms, harder as it goes
      return { jaws: Math.floor(t / 75) % 2 === 0 ? 1 : 0, rattle: k, turned: false, done: false };
    case "laugh":
      // two short bursts of jaw
      return { jaws: (t >= 150 && t < 450) || (t >= 600 && t < 900) ? (Math.floor(t / 100) % 2 === 0 ? 0.8 : 0.4) : 0, rattle: 0.25 * k, turned: false, done: false };
    case "cough":
      // dead silence, then one cough
      return { jaws: t >= 600 && t < 800 ? 1 : 0, rattle: 0, turned: false, done: false };
    case "silence":
      return { jaws: 0, rattle: 0, turned: t >= 200, done: false };
  }
}
