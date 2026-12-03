import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { matchScore, MIN_STRENGTH, strength, TOLERANCE } from "../src/face/match.ts";
import { BLENDSHAPES, CHANNELS, decodePose, encodePose, medianPose, POSE_BYTES, toPose, type RawFace } from "../src/face/pose.ts";

const numRuns = Number(process.env.PBT_RUNS ?? 300);
const pose = fc.uint8Array({ minLength: POSE_BYTES, maxLength: POSE_BYTES });
/** A face with a few clearly moved parts and the rest still, like a real funny face. */
const funnyFace = fc
  .uniqueArray(fc.nat(POSE_BYTES - 1), { minLength: 3, maxLength: 8 })
  .chain((on) => fc.tuple(fc.constant(on), fc.array(fc.integer({ min: 130, max: 255 }), { minLength: on.length, maxLength: on.length })))
  .map(([on, values]) => {
    const p = new Uint8Array(POSE_BYTES);
    on.forEach((i, k) => (p[i] = values[k]!));
    return p;
  });
const blank = new Uint8Array(POSE_BYTES);
const index = fc.nat(POSE_BYTES - 1);

describe("matchScore", () => {
  it("is always a whole number from 0 to 100", () => {
    fc.assert(fc.property(pose, pose, (t, a) => {
      const s = matchScore(t, a);
      expect(Number.isInteger(s) && s >= 0 && s <= 100).toBe(true);
    }), { numRuns });
  });

  it("gives 100 to an exact copy", () => {
    fc.assert(fc.property(pose, (t) => {
      expect(matchScore(t, t)).toBe(100);
    }), { numRuns });
  });

  it("gives 100 when every channel is within the tolerance (tracking jitter does not cost points)", () => {
    const jitter = fc.array(fc.integer({ min: -Math.floor(TOLERANCE * 255) + 1, max: Math.floor(TOLERANCE * 255) - 1 }), { minLength: POSE_BYTES, maxLength: POSE_BYTES });
    fc.assert(fc.property(funnyFace, jitter, (t, noise) => {
      // Jitter only on the parts that moved: still parts stay still on both faces.
      const a = t.map((v, i) => (v === 0 ? 0 : Math.max(16, Math.min(255, v + noise[i]!))));
      expect(matchScore(t, a)).toBe(100);
    }), { numRuns });
  });

  it("a blank face does not pass for a funny face, and a funny face does not pass for a blank one", () => {
    fc.assert(fc.property(funnyFace, (t) => {
      // Only faces strong enough to be lent are ever a target.
      fc.pre(strength(t) >= MIN_STRENGTH);
      expect(matchScore(t, blank)).toBeLessThan(20);
      expect(matchScore(blank, t)).toBeLessThan(20);
    }), { numRuns });
  });

  it("moving one channel of the attempt toward the target never lowers the score", () => {
    fc.assert(fc.property(pose, pose, index, fc.double({ min: 0, max: 1, noNaN: true }), (t, a, i, step) => {
      const closer = Uint8Array.from(a);
      closer[i] = Math.round(a[i]! + (t[i]! - a[i]!) * step);
      expect(matchScore(t, closer)).toBeGreaterThanOrEqual(matchScore(t, a));
    }), { numRuns });
  });

  it("adding a strong movement the target does not have lowers the score", () => {
    fc.assert(fc.property(funnyFace, index, (t, i) => {
      fc.pre(t[i] === 0);
      const extra = Uint8Array.from(t);
      extra[i] = 255;
      expect(matchScore(t, extra)).toBeLessThan(100);
    }), { numRuns });
  });

  it("dropping one of the target's strong movements lowers the score", () => {
    fc.assert(fc.property(funnyFace, (t) => {
      const i = t.findIndex((v) => v > 0);
      const missing = Uint8Array.from(t);
      missing[i] = 0;
      expect(matchScore(t, missing)).toBeLessThan(100);
    }), { numRuns });
  });

  it("a different funny face scores lower than the same one", () => {
    fc.assert(fc.property(funnyFace, funnyFace, (t, other) => {
      fc.pre(t.every((v, i) => v === 0 || other[i] === 0));
      expect(matchScore(t, other)).toBeLessThan(30);
    }), { numRuns });
  });

  it("copes with junk input without throwing or leaving the range", () => {
    const junk = fc.array(fc.oneof(fc.double(), fc.constant(NaN), fc.constant(Infinity), fc.integer({ min: -999, max: 999 })), { maxLength: 80 });
    fc.assert(fc.property(junk, junk, (t, a) => {
      const s = matchScore(t, a);
      expect(s >= 0 && s <= 100).toBe(true);
    }), { numRuns });
  });
});

describe("strength", () => {
  it("is 0 for a blank face, and adding movement never makes a face weaker", () => {
    expect(strength(blank)).toBe(0);
    fc.assert(fc.property(pose, index, fc.integer({ min: 0, max: 255 }), (p, i, more) => {
      const bigger = Uint8Array.from(p);
      bigger[i] = Math.max(p[i]!, more);
      expect(strength(bigger)).toBeGreaterThanOrEqual(strength(p));
    }), { numRuns });
  });

  it("a wide open mouth is enough to lend; a glance to the side is not", () => {
    const only = (name: string, value: number) => {
      const p = new Uint8Array(POSE_BYTES);
      p[CHANNELS.indexOf(name)] = value;
      return p;
    };
    expect(strength(only("jawOpen", 220))).toBeGreaterThanOrEqual(MIN_STRENGTH);
    expect(strength(only("eyeLookOutLeft", 255))).toBeLessThan(MIN_STRENGTH);
  });
});

describe("pose", () => {
  const raw = (over: Record<string, number> = {}, head: Partial<RawFace> = {}): RawFace => ({ shapes: over, yaw: 0, pitch: 0, roll: 0, ...head });

  it("has 57 channels and encodes to exactly 76 characters", () => {
    expect(CHANNELS.length).toBe(57);
    expect(BLENDSHAPES.length).toBe(51);
    fc.assert(fc.property(pose, (p) => {
      const text = encodePose(p);
      expect(text.length).toBe(76);
      expect(decodePose(text)).toEqual(p);
    }), { numRuns });
  });

  it("refuses anything that is not exactly an encoded pose", () => {
    fc.assert(fc.property(fc.anything(), (x) => {
      const out = decodePose(x);
      if (out !== null) {
        expect(typeof x === "string" && x.length === 76).toBe(true);
        expect(out.length).toBe(POSE_BYTES);
      }
    }), { numRuns });
    expect(decodePose("data:image/png;base64," + "A".repeat(54))).toBeNull();
    expect(decodePose("A".repeat(77))).toBeNull();
  });

  it("a face at rest is a blank pose, whatever the resting face looks like", () => {
    const shapes = fc.dictionary(fc.constantFrom(...BLENDSHAPES), fc.double({ min: 0, max: 1, noNaN: true }));
    fc.assert(fc.property(shapes, fc.double({ min: -1, max: 1, noNaN: true }), (rest, yaw) => {
      const face = raw(rest, { yaw });
      expect(toPose(face, face)).toEqual(blank);
    }), { numRuns });
  });

  it("only numbers come out, even from junk readings", () => {
    const junk = fc.dictionary(fc.string(), fc.oneof(fc.double(), fc.constant(NaN), fc.string(), fc.constant(null))) as fc.Arbitrary<Record<string, number>>;
    fc.assert(fc.property(junk, junk, (a, b) => {
      const p = toPose(raw(a, { yaw: NaN }), raw(b));
      expect(p.length).toBe(POSE_BYTES);
      expect([...p].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)).toBe(true);
    }), { numRuns });
  });

  it("turning the head one way fills that side only", () => {
    const p = toPose(raw({}, { yaw: 0.3 }), raw());
    const at = (name: string) => p[CHANNELS.indexOf(name)];
    expect(at("headTurnLeft")).toBeGreaterThan(100);
    expect(at("headTurnRight")).toBe(0);
  });

  it("the median of a burst ignores one bad frame", () => {
    fc.assert(fc.property(pose, pose, (good, bad) => {
      expect(medianPose([good, good, bad, good, good])).toEqual(good);
    }), { numRuns });
  });
});
