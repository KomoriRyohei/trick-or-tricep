import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hasWords, isBlocked } from "../src/shared/moderation.ts";
import { cleanName, MAX_NAME } from "../src/shared/names.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

const BLOCKED = ["fuck", "shit", "cunt", "nigger", "faggot", "whore", "fatso", "ugly", "kys", "asshole", "pussy", "bitch", "slut", "obese", "hideous"];
const LEET: Record<string, string> = { o: "0", e: "3", i: "1", a: "4", s: "5" };
const ACCENT: Record<string, string> = { a: "á", e: "é", i: "í", o: "ö", u: "ú" };

type Disguise = "plain" | "upper" | "leet" | "spaced" | "repeated" | "accent";
const disguise = (word: string, how: Disguise): string => {
  switch (how) {
    case "plain": return word;
    case "upper": return word.toUpperCase();
    case "leet": return [...word].map((c) => LEET[c] ?? c).join("");
    case "spaced": return [...word].join(" ");
    case "repeated": return [...word].map((c) => c.repeat(3)).join("");
    case "accent": return [...word].map((c) => ACCENT[c] ?? c).join("");
  }
};

describe("P5: the word list", () => {
  it("blocks every listed word however it is disguised, inside a sentence", () => {
    fc.assert(
      fc.property(fc.constantFrom(...BLOCKED), fc.constantFrom<Disguise>("plain", "upper", "leet", "spaced", "repeated", "accent"), fc.constantFrom("you are so", "nice bulk,", "I can see through your"), (word, how, lead) => {
        // "kys" has three letters, and spaced letters need at least three to be joined: it is covered
        expect(isBlocked(`${lead} ${disguise(word, how)} today`)).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("lets the skeleton be roasted: clean calls pass", () => {
    for (const text of [
      "Zero percent body fat... zero percent body!",
      "I can see through your back!",
      "Abs? That's a xylophone!",
      "Your shoulders are a mountain range!",
      "Nice bulk, skeleton!",
      "Calcium! Pure calcium!",
      "Your ribs are a harp!",
      "Class assessment of the bass guitar",
      "Scunthorpe has a lovely skeleton",
    ]) {
      expect(isBlocked(text), text).toBe(false);
    }
  });

  it("sounds that are not words have no letters or digits", () => {
    expect(hasWords("")).toBe(false);
    expect(hasWords(" ... !? ")).toBe(false);
    expect(hasWords("a")).toBe(true);
    expect(hasWords("7")).toBe(true);
  });

  it("a name is never on the list, never over 20 characters, and falls back to Skeleton #<number>", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), fc.stringMatching(/^[a-z0-9]{1,12}$/), (raw, id) => {
        const name = cleanName(raw, id);
        expect(isBlocked(name)).toBe(false);
        expect([...name].length).toBeLessThanOrEqual(MAX_NAME);
        expect(name).not.toBe("");
      }),
      { numRuns: runs },
    );
    expect(cleanName("", "abc")).toMatch(/^Skeleton #\d+$/);
    expect(cleanName(undefined, "abc")).toMatch(/^Skeleton #\d+$/);
    expect(cleanName("f u c k", "abc")).toMatch(/^Skeleton #\d+$/);
    expect(cleanName("Ann", "abc")).toBe("Ann");
  });
});
