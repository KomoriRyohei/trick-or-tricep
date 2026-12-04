/**
 * Who may be written to the belt, the hall and the public record (requirements 20.1). Pure.
 * A shout is eligible for the belt only if it is a call a visitor can read without wincing: enough words, enough letters, the
 * judge says it makes sense as a call, and the three judged parts add up to something, so that loudness alone never wins.
 * Eligibility never changes the score: it only decides where a shout may be written.
 */
export const MIN_WORDS = 2;
export const MIN_LETTERS = 8;
/** bite + form + fit (the volume part is not counted). */
export const MIN_PARTS = 12;

/** Lower case, accents removed, and everything that is not a letter, a digit or an apostrophe is a space. */
export function normalise(text: string): string {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim();
}

/** A word is a run of the normalised text with at least one letter or digit (an apostrophe alone is not a word). */
export const countWords = (text: string): number => normalise(text).split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Letters only: digits and apostrophes are not letters. */
export const countLetters = (text: string): number => [...normalise(text)].filter((c) => /\p{L}/u.test(c)).length;

export interface EligibleInput {
  /** The recognised words of the shout. */
  text: string;
  /** The judge's answer to "does it make sense as a call at the skeleton". Only the boolean `true` counts. */
  call: unknown;
  bite: number;
  form: number;
  fit: number;
}

export type Why = "words" | "letters" | "call" | "parts";

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** The first rule that is not met (words, letters, call, parts), or `null` when the shout is eligible. */
export function whyNot(i: EligibleInput): Why | null {
  if (countWords(i.text) < MIN_WORDS) return "words";
  if (countLetters(i.text) < MIN_LETTERS) return "letters";
  if (i.call !== true) return "call";
  if (!isNum(i.bite) || !isNum(i.form) || !isNum(i.fit) || i.bite + i.form + i.fit < MIN_PARTS) return "parts";
  return null;
}

export const isEligible = (i: EligibleInput): boolean => whyNot(i) === null;
