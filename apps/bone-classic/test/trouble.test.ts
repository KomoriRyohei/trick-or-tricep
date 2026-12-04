import { describe, expect, it } from "vitest";
import { en } from "../src/copy/en.ts";
import { isBlocked } from "../src/shared/moderation.ts";

/** P35: every error state has a joke and a plain instruction (requirements 18.33 to 18.36). */
const JOKES: Record<string, string> = {
  busy: "Patience. I have been waiting 200 years.",
  quiet: "Was that a shout? My ribs did not even hum.",
  nothingHeard: "That was wind. I know wind: it goes straight through me.",
  late: "The plate went dark. So did your moment.",
  moderated: "I have no stomach for that. Literally.",
  micDenied: "No microphone, no roast. I will stand here looking magnificent.",
  noRecognition: "This browser cannot hear you. I cannot either: no ears.",
  judgeResting: "The judge stepped out. The house rules will do; they have no heart either.",
  network: "The line went dead. Fitting.",
  notACall: "I listened with the ears I do not have. That was not a call.",
};

const plainOf = (entry: { plain: string | ((fence: number) => string) }): string => (typeof entry.plain === "function" ? entry.plain(12) : entry.plain);

describe("P35: bone jokes with a plain instruction", () => {
  const keys = Object.keys(en.trouble);

  it("has an entry for each error state (the nine of 18.34 and the not-a-call of 20.4), and no other", () => {
    expect(keys.sort()).toEqual(Object.keys(JOKES).sort());
  });

  it("says each joke word for word", () => {
    for (const [key, joke] of Object.entries(JOKES)) expect((en.trouble as Record<string, { joke: string }>)[key]!.joke).toBe(joke);
  });

  it("follows every joke with a different, plain instruction", () => {
    for (const key of keys) {
      const entry = (en.trouble as Record<string, { joke: string; plain: string | ((fence: number) => string) }>)[key]!;
      const plain = plainOf(entry);
      expect(entry.joke.length, key).toBeGreaterThan(10);
      expect(plain.length, key).toBeGreaterThan(20);
      expect(plain, key).not.toBe(entry.joke);
      // the instruction says what to do or what happened, in the plain voice: it ends as a sentence and does not repeat the joke
      expect(plain, key).toMatch(/[.!]$/);
      expect(plain, key).not.toContain(entry.joke);
      expect(isBlocked(entry.joke), key).toBe(false);
      expect(isBlocked(plain), key).toBe(false);
    }
  });

  it("makes the joke on the skeleton: no insult aimed at the player", () => {
    for (const key of keys) {
      const joke = (en.trouble as Record<string, { joke: string }>)[key]!.joke;
      expect(joke, key).not.toMatch(/\b(you are|you're|your voice|stupid|idiot|loser|pathetic|useless)\b/i);
    }
  });

  it("keeps the plain texts that 10.2 and the end-to-end script rely on", () => {
    expect(en.trouble.late.plain(12)).toContain("Refused: the microphone had moved on (fence 12 is stale).");
    expect(en.trouble.moderated.plain.startsWith("Not shown.")).toBe(true);
    expect(en.status.refused(12)).toBe("Refused: the microphone had moved on (fence 12 is stale).");
  });
});
