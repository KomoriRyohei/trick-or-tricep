import { describe, expect, it } from "vitest";
import { en } from "../src/copy/en.ts";
import { isBlocked } from "../src/shared/moderation.ts";

/** Every string the page can say, with sample values for the ones that take arguments. */
function allStrings(): string[] {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string") out.push(value);
    else if (typeof value === "function") {
      const f = value as (...args: unknown[]) => unknown;
      for (const args of [[1], [2, 3, 4, 5, 6], ["Ann", 5], ["Ann", 87, "Abs? That's a xylophone!"], ["Ann", 87, null], [1_700_000_000_000]]) {
        try {
          const r = f(...args);
          if (typeof r === "string") out.push(r);
        } catch {
          /* wrong arguments for this one */
        }
      }
    } else if (typeof value === "object" && value !== null) for (const v of Object.values(value)) walk(v);
  };
  walk(en);
  return out;
}

describe("the wording (.kiro/steering/voice.md)", () => {
  const strings = allStrings();

  it("has no emoji, no Japanese, and nothing on the word list", () => {
    expect(strings.length).toBeGreaterThan(50);
    for (const s of strings) {
      expect(s, s).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(s, s).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff]/);
      expect(isBlocked(s), s).toBe(false);
    }
  });

  it("is plain about audio: the site never receives it", () => {
    for (const s of Object.values(en.notice)) expect(s).toMatch(/never receives audio/);
    expect(en.notice.cloud).toMatch(/send your audio to its maker/);
    expect(en.notice.local).toMatch(/on this device/);
  });

  it("has the first-visit preface word for word", () => {
    expect(en.preface).toBe("In Japan, crowds shout praise at bodybuilders. Here, the bodybuilder is a skeleton. Roast it lovingly.");
  });

  it("says the late shout line the way the record does", () => {
    expect(en.status.refused(12)).toBe("Refused: the microphone had moved on (fence 12 is stale).");
  });
});
