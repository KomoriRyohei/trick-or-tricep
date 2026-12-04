import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BELT_FX_MS, DARK_MS, DIM_LEVEL, DIM_MS, RATTLE_MAX, SNAP_MS, TREMBLE_MS, beltFx, chestLift, chinDeg, darkness, engraving, exampleIndex, fuseLeft, gazeFor, loudLook, moodAt,
  poseClock, prideOf, prideStep, puffOf, rattleOffset, snapOffset, trembleX, type StageEvent,
} from "../src/shared/haunt.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const weird = fc.oneof(fc.double({ noDefaultInfinity: false }), fc.constant(undefined), fc.constant("x"), fc.constant(null), fc.constant({}));

describe("P24: the pose clock's phases", () => {
  it("splits every pose into snap, hold and tremble without overlap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2_000_000_000 }), (t) => {
        const c = poseClock(t);
        expect(c.sinceMs + c.leftMs).toBe(8000);
        expect(c.phase === "snap").toBe(c.sinceMs < SNAP_MS);
        expect(c.phase === "tremble").toBe(c.leftMs < TREMBLE_MS);
        expect(c.phase === "hold").toBe(c.sinceMs >= SNAP_MS && c.leftMs >= TREMBLE_MS);
        expect(c.tremble > 0).toBe(c.leftMs < TREMBLE_MS);
        expect(c.tremble).toBeLessThan(1);
        expect(c.snap).toBeGreaterThanOrEqual(0);
        expect(c.snap < 1).toBe(c.phase === "snap");
      }),
      { numRuns: runs },
    );
  });
  it("snaps exactly at multiples of 8000 and trembles just before", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100_000 }), (k) => {
        expect(poseClock(8000 * k).phase).toBe("snap");
        expect(poseClock(8000 * k - 1).phase).toBe("tremble");
        expect(poseClock(8000 * k).index).not.toBe(poseClock(8000 * k - 1).index);
      }),
      { numRuns: runs },
    );
  });
  it("trembles more as the change comes", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000 }), fc.integer({ min: 0, max: 7999 }), fc.integer({ min: 0, max: 7999 }), (k, a, b) => {
        const [x, y] = a <= b ? [a, b] : [b, a];
        expect(poseClock(8000 * k + y).tremble).toBeGreaterThanOrEqual(poseClock(8000 * k + x).tremble);
      }),
      { numRuns: runs },
    );
  });
  it("overshoots a little in the snap and rests at the pose", () => {
    expect(snapOffset(1, false)).toEqual({ rot: 0, scale: 1 });
    expect(snapOffset(0, false).rot).toBeGreaterThan(5);
    let past = false;
    for (let k = 0; k <= 1; k += 0.01) {
      const o = snapOffset(k, false);
      expect(Math.abs(o.rot)).toBeLessThanOrEqual(8);
      if (o.rot < -0.01) past = true;
    }
    expect(past).toBe(true);
  });
});

describe("P25: loudness to rattle and exposure", () => {
  it("is monotone and bounded", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const x = loudLook(lo, false);
        const y = loudLook(hi, false);
        expect(y.rattle).toBeGreaterThanOrEqual(x.rattle);
        expect(y.exposure).toBeGreaterThanOrEqual(x.exposure);
        for (const v of [x, y]) {
          expect(v.rattle).toBeGreaterThanOrEqual(0);
          expect(v.rattle).toBeLessThanOrEqual(RATTLE_MAX);
          expect(v.exposure).toBeGreaterThanOrEqual(0);
          expect(v.exposure).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: runs },
    );
  });
  it("is still for anything that is not a number, and the offset never passes its amplitude", () => {
    fc.assert(
      fc.property(weird, (v) => {
        if (typeof v === "number" && Number.isFinite(v)) return;
        expect(loudLook(v, false)).toEqual({ rattle: 0, exposure: 0 });
      }),
      { numRuns: runs },
    );
    fc.assert(
      fc.property(fc.double({ min: 0, max: 10, noNaN: true }), fc.integer({ min: 0, max: 1e7 }), (amp, ms) => {
        const o = rattleOffset(amp, ms);
        const a = Math.min(amp, RATTLE_MAX);
        expect(Math.abs(o.x)).toBeLessThanOrEqual(a + 1e-9);
        expect(Math.abs(o.y)).toBeLessThanOrEqual(a * 0.6 + 1e-9);
      }),
      { numRuns: runs },
    );
  });
});

describe("P26: the belt's score shows as pride", () => {
  it("is monotone and bounded", () => {
    fc.assert(
      fc.property(fc.double({ min: -50, max: 200, noNaN: true }), fc.double({ min: -50, max: 200, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(prideOf(hi)).toBeGreaterThanOrEqual(prideOf(lo));
        for (const f of [prideOf, (s: number) => puffOf(prideOf(s)), (s: number) => prideStep(prideOf(s))]) {
          expect(f(hi)).toBeGreaterThanOrEqual(f(lo));
        }
        expect(chinDeg(prideOf(hi))).toBeLessThanOrEqual(chinDeg(prideOf(lo)));
        expect(chestLift(prideOf(hi))).toBeGreaterThanOrEqual(chestLift(prideOf(lo)));
        expect(prideOf(hi)).toBeLessThanOrEqual(1);
        expect(prideOf(lo)).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: runs },
    );
    expect(prideOf(0)).toBe(0);
    expect(prideOf(100)).toBe(1);
    expect(prideOf(Number.NaN)).toBe(0);
  });
});

describe("P28: reduced motion gives the still form", () => {
  it("has no rattle, tremble, snap, flash or slide, and only steady steps", () => {
    fc.assert(
      fc.property(fc.double({ min: -1, max: 2, noNaN: true }), fc.integer({ min: 0, max: 1e6 }), fc.double({ min: -100, max: 6000, noNaN: true }), (x, ms, s) => {
        expect(loudLook(x, true).rattle).toBe(0);
        expect([0, 0.25, 0.5, 0.75, 1]).toContain(loudLook(x, true).exposure);
        expect(trembleX(x, ms, true)).toBe(0);
        expect(snapOffset(x, true)).toEqual({ rot: 0, scale: 1 });
        const f = beltFx(s, true);
        expect(f.flash).toBe(0);
        expect(f.beltDy).toBe(0);
        expect([0, 1]).toContain(f.beltOpacity);
        expect([0, DIM_LEVEL]).toContain(darkness(s, true));
        expect([0, 0.2, 0.4, 0.6, 0.8, 1]).toContain(fuseLeft(s, true));
      }),
      { numRuns: runs },
    );
  });
});

describe("P29: timelines and moods", () => {
  it("the fuse is monotone in the time left and in 0..1", () => {
    fc.assert(
      fc.property(fc.double({ min: -100, max: 9000, noNaN: true }), fc.double({ min: -100, max: 9000, noNaN: true }), fc.boolean(), (a, b, r) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(fuseLeft(hi, r)).toBeGreaterThanOrEqual(fuseLeft(lo, r));
        expect(fuseLeft(lo, r)).toBeGreaterThanOrEqual(0);
        expect(fuseLeft(hi, r)).toBeLessThanOrEqual(1);
      }),
      { numRuns: runs },
    );
    expect(fuseLeft(5000, false)).toBe(1);
    expect(fuseLeft(0, false)).toBe(0);
  });
  it("the dark beat is a beat: dark at the end of the hold, then gone", () => {
    expect(darkness(0, false)).toBeGreaterThan(0.8);
    expect(darkness(DARK_MS, false)).toBe(0);
    expect(darkness(-1, false)).toBe(0);
    expect(darkness(DIM_MS - 1, true)).toBe(DIM_LEVEL);
    fc.assert(
      fc.property(fc.double({ min: 0, max: 2000, noNaN: true }), fc.double({ min: 0, max: 2000, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(darkness(hi, false)).toBeLessThanOrEqual(darkness(lo, false));
      }),
      { numRuns: runs },
    );
  });
  it("the belt effect ends at rest, with the belt clamped on", () => {
    fc.assert(
      fc.property(fc.double({ min: BELT_FX_MS, max: 1e7, noNaN: true }), (s) => {
        expect(beltFx(s, false)).toEqual({ flash: 0, afterimage: 0, afterScale: 1, beltDy: 0, beltOpacity: 1, bloom: 0, active: false });
      }),
      { numRuns: runs },
    );
    fc.assert(
      fc.property(fc.double({ min: 0, max: BELT_FX_MS, noNaN: true, noDefaultInfinity: true }), fc.boolean(), (s, r) => {
        const f = beltFx(s, r);
        for (const v of [f.flash, f.afterimage, f.beltOpacity, f.bloom]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        expect(f.beltDy).toBeLessThanOrEqual(0);
        if (s < 1000) expect(f.beltOpacity).toBe(0); // the old belt is gone while the old name burns
      }),
      { numRuns: runs },
    );
  });
  it("moods follow the events and nothing else", () => {
    const at = 1000;
    const took: StageEvent = { kind: "took", at };
    const kept: StageEvent = { kind: "kept", at };
    const refused: StageEvent = { kind: "refused", at };
    expect(moodAt(at - 1, took)).toBe("pose");
    expect(moodAt(at, took)).toBe("proud");
    expect(moodAt(at + 1999, took)).toBe("proud");
    expect(moodAt(at + 2000, took)).toBe("pose");
    expect(moodAt(at, kept)).toBe("shrug");
    expect(moodAt(at + 2000, kept)).toBe("point");
    expect(moodAt(at + 3200, kept)).toBe("pose");
    expect(moodAt(at, refused)).toBe("back");
    expect(moodAt(at + 3500, refused)).toBe("pose");
    expect(moodAt(at, null)).toBe("pose");
    expect(moodAt(Number.NaN, took)).toBe("pose");
  });
  it("the skull faces the viewer when listening, away when another holds", () => {
    for (const mic of ["free", "held", "delivered"] as const) {
      expect(gazeFor(true, mic, false)).toBe("viewer");
      expect(gazeFor(false, mic, true)).toBe(mic === "held" ? "viewer" : "pose");
      expect(gazeFor(false, mic, false)).toBe(mic === "held" ? "away" : "pose");
    }
  });
});

describe("P30: small texts", () => {
  it("engraves at most 13 characters and never a tag", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.double({ min: -50, max: 200, noNaN: true }), (name, score) => {
        const e = engraving(name, score);
        expect(Array.from(e).length).toBeLessThanOrEqual(13);
        expect(e).not.toMatch(/[<>&"']/);
        expect(e).toMatch(/\d+$/);
      }),
      { numRuns: runs },
    );
  });
  it("picks an example in range for any pose", () => {
    fc.assert(
      fc.property(fc.integer({ min: -100, max: 100 }), fc.integer({ min: 1, max: 9 }), (i, n) => {
        const x = exampleIndex(i, n);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(n);
      }),
      { numRuns: runs },
    );
  });
});
