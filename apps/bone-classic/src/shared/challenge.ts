import { isBlocked } from "./moderation.ts";
import { MAX_NAME } from "./names.ts";
import { WORLD } from "./params.ts";

/** "Beat my 87": a link to the page with a target above the stage. Pure. */
export function challengeLink(score: number, name: string, arena: string): string {
  const s = Math.min(100, Math.max(0, Math.round(Number.isFinite(score) ? score : 0)));
  const q = `beat=${s}&by=${encodeURIComponent(name)}`;
  return arena === WORLD ? `/?${q}` : `/?${q}&arena=${encodeURIComponent(arena)}`;
}

export interface Challenge {
  beat: number;
  by: string;
}

/** The target a link asks for, or `null`. The name is cleaned like any name and replaced if it is on the word list. */
export function readChallenge(beat: string | null, by: string | null): Challenge | null {
  if (beat === null || !/^\d{1,3}$/.test(beat)) return null;
  const n = Number(beat);
  if (n > 100) return null;
  const kept = (by ?? "").replace(/[^\p{L}\p{N} _.'#-]/gu, "").replace(/\s+/g, " ").trim();
  const cut = [...kept].slice(0, MAX_NAME).join("").trim();
  return { beat: n, by: cut === "" || isBlocked(cut) ? "a skeleton" : cut };
}

export type Verdict = "beaten" | "tied" | "short";

export function challengeVerdict(beat: number, score: number): Verdict {
  return score > beat ? "beaten" : score === beat ? "tied" : "short";
}
