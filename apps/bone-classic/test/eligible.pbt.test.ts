import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MIN_LETTERS, MIN_PARTS, MIN_WORDS, countLetters, countWords, isEligible, normalise, whyNot } from "../src/shared/eligible.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const parts = fc.record({ bite: fc.integer({ min: 0, max: 45 }), form: fc.integer({ min: 0, max: 15 }), fit: fc.integer({ min: 0, max: 10 }) });
const word = fc.constantFrom("hollow", "bones", "rattle", "ribs", "your", "is", "a", "harp", "x", "skull", "abs", "no", "the", "email");
const sep = fc.constantFrom(" ", ", ", "! ", " - ", "?? ", "  ", "... ");

describe("P54: eligibility for the belt", () => {
  it("holds exactly when there are at least 2 words, at least 8 letters, call is true and bite + form + fit is at least 12", () => {
    expect([MIN_WORDS, MIN_LETTERS, MIN_PARTS]).toEqual([2, 8, 12]);
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), fc.oneof(fc.boolean(), fc.anything()), parts, (text, call, p) => {
        const expected = countWords(text) >= 2 && countLetters(text) >= 8 && call === true && p.bite + p.form + p.fit >= 12;
        expect(isEligible({ text, call, ...p })).toBe(expected);
        expect(whyNot({ text, call, ...p }) === null).toBe(expected);
      }),
      { numRuns: runs },
    );
  });

  it("counts the words and the letters of what was said, whatever the case, the accents and the punctuation", () => {
    fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 6 }), fc.array(sep, { minLength: 6, maxLength: 6 }), (words, seps) => {
        const said = words.map((w, i) => w + (i < words.length - 1 ? seps[i]! : "")).join("");
        expect(countWords(said)).toBe(words.length);
        expect(countLetters(said)).toBe(words.join("").length);
        const shouted = `${said}!!!`.toUpperCase();
        expect(countWords(shouted)).toBe(words.length);
        expect(countLetters(shouted)).toBe(words.join("").length);
        const accented = said.replaceAll("e", "é").replaceAll("a", "à");
        expect(countWords(accented)).toBe(words.length);
        expect(countLetters(accented)).toBe(words.join("").length);
      }),
      { numRuns: runs },
    );
  });

  it("names the first rule that fails, in the order words, letters, call, parts", () => {
    const p = { bite: 20, form: 8, fit: 4 };
    expect(whyNot({ text: "yes", call: true, ...p })).toBe("words");
    expect(whyNot({ text: "no way", call: true, ...p })).toBe("letters");
    expect(whyNot({ text: "No the email", call: false, ...p })).toBe("call");
    expect(whyNot({ text: "Your ribs are a harp", call: true, bite: 6, form: 3, fit: 2 })).toBe("parts");
    expect(whyNot({ text: "Your ribs are a harp", call: true, ...p })).toBeNull();
    // exactly at the edges: 2 words and 8 letters, and 12 points
    expect(isEligible({ text: "ab cdefgh", call: true, bite: 12, form: 0, fit: 0 })).toBe(true);
    expect(isEligible({ text: "ab cdefg", call: true, bite: 12, form: 0, fit: 0 })).toBe(false);
    expect(isEligible({ text: "ab cdefgh", call: true, bite: 11, form: 0, fit: 0 })).toBe(false);
  });

  it("does not count digits as letters, or an apostrophe as a word", () => {
    expect(countLetters("1 2 3 4 5 6 7 8 9")).toBe(0);
    expect(countWords("1 2 3")).toBe(3);
    expect(countWords("' ' hello world")).toBe(2);
    expect(normalise("  Héllo,   WORLD!! ")).toBe("hello world");
  });

  it("is never helped by a call that is not exactly true, and never hurt by a higher part", () => {
    fc.assert(
      fc.property(fc.anything(), parts, parts, (junk, a, b) => {
        if (junk !== true) expect(isEligible({ text: "Your ribs are a harp", call: junk, ...a })).toBe(false);
        const hi = { bite: Math.max(a.bite, b.bite), form: Math.max(a.form, b.form), fit: Math.max(a.fit, b.fit) };
        if (isEligible({ text: "Your ribs are a harp", call: true, ...a })) expect(isEligible({ text: "Your ribs are a harp", call: true, ...hi })).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("is false for parts that are not numbers", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, "40" as unknown as number, undefined as unknown as number]) expect(isEligible({ text: "Your ribs are a harp", call: true, bite: bad, form: 5, fit: 5 })).toBe(false);
  });
});
