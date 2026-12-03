import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { matchScore, MIN_STRENGTH, partOf, partReport, PARTS, strength } from "../src/face/match.ts";
import { CHANNELS, POSE_BYTES } from "../src/face/pose.ts";
import { RESTING, SLIDER_KEYS, sliderPose, slidersFrom, sliderView, type Sliders } from "../src/face/sliders.ts";

const numRuns = Number(process.env.PBT_RUNS ?? 300);
const two = fc.double({ min: -1, max: 1, noNaN: true });
const sliders: fc.Arbitrary<Sliders> = fc.record({ brow: two, eye: two, gaze: two, smile: two, lips: two, jaw: fc.double({ min: 0, max: 1, noNaN: true }), turn: two });
const pose = fc.uint8Array({ minLength: POSE_BYTES, maxLength: POSE_BYTES });

describe("sliders", () => {
  it("at rest give a blank face", () => {
    expect(sliderPose(RESTING)).toEqual(new Uint8Array(POSE_BYTES));
  });

  it("give back the settings they were made from", () => {
    fc.assert(fc.property(sliders, (s) => {
      const back = slidersFrom(sliderPose(s));
      for (const key of SLIDER_KEYS) expect(Math.abs(back[key] - s[key])).toBeLessThanOrEqual(1 / 255 + 1e-9);
    }), { numRuns });
  });

  it("each move only its own channels, and the same on both sides of the face", () => {
    fc.assert(fc.property(fc.constantFrom(...SLIDER_KEYS), two, (key, value) => {
      const p = sliderPose({ [key]: key === "jaw" ? Math.abs(value) : value });
      const moved = CHANNELS.filter((_, i) => p[i]! > 0);
      const levels = new Set(moved.map((name) => p[CHANNELS.indexOf(name)]));
      expect(levels.size).toBeLessThanOrEqual(1);
      expect(moved.length).toBeLessThanOrEqual(2);
      const left = moved.filter((n) => n.endsWith("Left")).length;
      const right = moved.filter((n) => n.endsWith("Right")).length;
      // Brows, eyes and mouth corners move as a pair; the gaze and the head go to one side.
      if (key !== "gaze" && key !== "turn") expect(left).toBe(right);
    }), { numRuns });
  });

  it("cope with junk without leaving the pose format", () => {
    const junk = fc.dictionary(fc.constantFrom(...SLIDER_KEYS, "other"), fc.oneof(fc.double(), fc.constant(NaN), fc.string(), fc.constant(null))) as fc.Arbitrary<Partial<Sliders>>;
    fc.assert(fc.property(junk, (s) => {
      const p = sliderPose(s);
      expect(p.length).toBe(POSE_BYTES);
      expect([...p].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)).toBe(true);
    }), { numRuns });
  });

  it("can always make a face strong enough to lend", () => {
    expect(strength(sliderPose({ jaw: 1 }))).toBeGreaterThanOrEqual(MIN_STRENGTH);
    expect(strength(sliderPose({ smile: 1, brow: 1 }))).toBeGreaterThanOrEqual(MIN_STRENGTH);
  });

  it("can copy exactly what they are asked to copy: the slider view of any face scores 100 against itself", () => {
    fc.assert(fc.property(pose, (p) => {
      const view = sliderView(p);
      expect(matchScore(view, sliderPose(slidersFrom(view)))).toBe(100);
      // And the view is stable: taking it twice changes nothing.
      expect(sliderView(view)).toEqual(view);
    }), { numRuns });
  });
});

describe("partReport", () => {
  it("names a part only from the fixed list, and nothing for an exact copy", () => {
    fc.assert(fc.property(pose, pose, (t, a) => {
      const { worst, best } = partReport(t, a);
      if (worst !== null) expect(PARTS).toContain(worst);
      if (best !== null) expect(PARTS).toContain(best);
      expect(worst === null || worst !== best).toBe(true);
      expect(partReport(t, t).worst).toBeNull();
    }), { numRuns });
  });

  it("blames the one part that was changed", () => {
    fc.assert(fc.property(sliders, fc.constantFrom(...SLIDER_KEYS), (s, key) => {
      const target = sliderPose({ ...s, [key]: 1 });
      const attempt = sliderPose({ ...s, [key]: 0 });
      const channel = CHANNELS[target.findIndex((v, i) => v !== attempt[i])]!;
      expect(partReport(target, attempt).worst).toBe(partOf(channel));
    }), { numRuns });
  });

  it("puts every channel in exactly one part", () => {
    for (const name of CHANNELS) expect(PARTS).toContain(partOf(name));
  });
});
