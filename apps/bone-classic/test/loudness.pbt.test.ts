import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { loudFrom } from "../src/shared/loudness.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const frame = fc.double({ min: 0, max: 1, noNaN: true });
const frames = fc.array(frame, { minLength: 1, maxLength: 60 });

describe("P15: loudness is one number from 0 to 100", () => {
  it("is a whole number from 0 to 100, even for frames that are not numbers", () => {
    fc.assert(
      fc.property(fc.array(fc.anything() as fc.Arbitrary<number>, { maxLength: 40 }), fc.array(fc.anything() as fc.Arbitrary<number>, { maxLength: 40 }), (ambient, shout) => {
        const v = loudFrom(ambient, shout);
        expect(Number.isInteger(v) && v >= 0 && v <= 100).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("is 0 when the shout is not above the room", () => {
    fc.assert(
      fc.property(frame, fc.integer({ min: 1, max: 30 }), fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 1, maxLength: 30 }), (room, n, quiet) => {
        const ambient = Array.from({ length: n }, () => room);
        const shout = quiet.map((q) => Math.min(q, room));
        expect(loudFrom(ambient, shout)).toBe(0);
      }),
      { numRuns: runs },
    );
    expect(loudFrom([0.01, 0.01], [])).toBe(0);
  });

  it("does not go down when any frame of the shout gets louder", () => {
    fc.assert(
      fc.property(frames, frames, fc.nat(), frame, (ambient, shout, at, louder) => {
        const i = at % shout.length;
        const raised = shout.map((f, j) => (j === i ? Math.max(f, louder) : f));
        expect(loudFrom(ambient, raised)).toBeGreaterThanOrEqual(loudFrom(ambient, shout));
      }),
      { numRuns: runs },
    );
  });

  it("a shout 40 dB over the room is 100", () => {
    expect(loudFrom([0.001, 0.001], [0.1, 0.1])).toBe(100);
    expect(loudFrom([0.01], [0.01])).toBe(0);
  });
});
