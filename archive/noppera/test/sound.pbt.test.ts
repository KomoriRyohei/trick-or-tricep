import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createSound, FREQ_MAX, FREQ_MIN, toneFor } from "../src/client/sound.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const score = fc.double({ min: -50, max: 150, noNaN: true });
const limit = fc.constantFrom(60, 70);

describe("the score as sound", () => {
  it("stays inside 220 Hz to 880 Hz, whatever the score", () => {
    fc.assert(
      fc.property(fc.oneof(score, fc.constant(Number.NaN), fc.constant(Infinity), fc.constant(-Infinity)), limit, (s, lim) => {
        const { freq } = toneFor(s, lim);
        expect(freq).toBeGreaterThanOrEqual(FREQ_MIN);
        expect(freq).toBeLessThanOrEqual(FREQ_MAX);
      }),
      { numRuns: runs },
    );
  });

  it("never gets lower as the score rises", () => {
    fc.assert(
      fc.property(score, score, limit, (a, b, lim) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        expect(toneFor(low, lim).freq).toBeLessThanOrEqual(toneFor(high, lim).freq);
      }),
      { numRuns: runs },
    );
  });

  it("reaches the two ends: 220 Hz at 0 and 880 Hz at 100", () => {
    expect(toneFor(0, 60).freq).toBe(FREQ_MIN);
    expect(toneFor(100, 60).freq).toBe(FREQ_MAX);
  });

  it("changes the timbre exactly at the limit", () => {
    fc.assert(
      fc.property(score, limit, (s, lim) => {
        expect(toneFor(s, lim).timbre).toBe(s >= lim ? "bright" : "soft");
      }),
      { numRuns: runs },
    );
    expect(toneFor(59, 60).timbre).toBe("soft");
    expect(toneFor(60, 60).timbre).toBe("bright");
    expect(toneFor(69, 70).timbre).toBe("soft");
    expect(toneFor(70, 70).timbre).toBe("bright");
  });

  it("works silently where there is no Web Audio, and remembers the switch", () => {
    const kept: Record<string, string> = {};
    const storage = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) };
    const sound = createSound(storage);
    expect(sound.available).toBe(false);
    expect(sound.enabled()).toBe(true);
    sound.unlock();
    sound.tone(80, 60);
    sound.beep(3);
    sound.taken();
    sound.missed();
    sound.stopTone();
    sound.setEnabled(false);
    expect(createSound(storage).enabled()).toBe(false);
    sound.setEnabled(true);
    expect(createSound(storage).enabled()).toBe(true);
  });
});
