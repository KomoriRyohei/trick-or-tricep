/**
 * The fixed word list. A shout or a name that hits it scores 0 and is shown to nobody. Pure.
 * It looks at what a person could type or say, after the usual disguises: capitals, accents, spaces between letters,
 * numbers for letters (f0ck), repeated letters (fuuuck). It is a first gate, not the whole judgement:
 * the AI judge moderates in the same call too.
 *
 * The skeleton may be roasted ("zero percent body fat" passes). Body-shaming of people, slurs, sexual or vulgar wording
 * and urging self-harm do not.
 */
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };

/** Lower case, no accents, numbers and symbols read as the letters they stand for. */
export function normalise(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[013457@$]/g, (c) => LEET[c] ?? c);
}

/** Every run of the same letter becomes one letter. */
const squash = (s: string): string => s.replace(/(.)\1+/g, "$1");

/** Words that must match as they are, because their squashed form is an ordinary word ("ass" would become "as"). */
const EXACT_ONLY = ["ass", "coon"];
/** Whole words (with the usual endings). */
const WORDS = [
  "fuck", "shit", "cunt", "dick", "cock", "cum", "pussy", "twat", "slut", "whore", "asshole", "tits", "porn", "porno",
  "rape", "rapist", "blowjob", "handjob", "dildo", "bitch",
  "kike", "spic", "chink", "gook", "dyke", "fag", "faggot", "tranny", "retard", "retarded", "nigger", "nigga",
  "fatso", "fatty", "obese", "ugly", "hideous", "disgusting", "anorexic",
  "kys",
];
/** Long enough to be found inside the text with the spaces taken out (short ones would match across word borders: "who relaxes"). */
const STEMS = ["nigger", "nigga", "faggot", "fucker", "fucking", "motherfuck", "asshole", "fatass", "fatpig", "fatcow", "killyourself", "hangyourself", "killyoursel", "blowjob", "handjob", "cumshot"];

const EXACT_SET = new Set(EXACT_ONLY);
const WORD_SET = new Set(WORDS.map(squash));
const STEM_LIST = STEMS.map(squash);
const ENDINGS = ["", "s", "es", "ed", "er", "ers", "ing", "y", "ies"];

function wordHit(token: string): boolean {
  const squashed = squash(token);
  for (const end of ENDINGS) {
    if (end !== "" && !token.endsWith(end)) continue;
    const base = end === "" ? token : token.slice(0, token.length - end.length);
    if (EXACT_SET.has(base)) return true;
    const sbase = end === "" ? squashed : squash(base);
    if (WORD_SET.has(sbase)) return true;
  }
  return false;
}

/** True if the text hits the list. */
export function isBlocked(text: string): boolean {
  const n = normalise(text);
  const tokens = n.split(/[^a-z]+/).filter((t) => t !== "");
  if (tokens.some(wordHit)) return true;
  // Letters said or typed one at a time ("f u c k"): join the runs of single letters.
  let run = "";
  for (const t of [...tokens, ""]) {
    if (t.length === 1) run += t;
    else {
      if (run.length >= 3 && wordHit(run)) return true;
      run = "";
    }
  }
  const flat = squash(n.replace(/[^a-z]/g, ""));
  return STEM_LIST.some((stem) => flat.includes(stem));
}

/** True if there is at least one letter or digit: sounds that did not become words have none. */
export const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);
