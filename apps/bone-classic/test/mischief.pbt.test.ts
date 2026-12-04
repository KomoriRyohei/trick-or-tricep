import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  IDLE_MS, MAX_FINGERS, MAX_NUDGES, NUDGE_GAP_MS, NUDGE_MS, SECRET_WINDOW_MS, SILENT_MS, cupDue, fingersFor, gestureAt, nudgeKind, secretTap, type NudgeState,
} from "../src/shared/mischief.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const state = fc.record({
  idleMs: fc.integer({ min: 0, max: 60_000 }),
  micFree: fc.boolean(),
  pressed: fc.boolean(),
  reduced: fc.boolean(),
  sinceLastMs: fc.oneof(fc.integer({ min: 0, max: 60_000 }), fc.constant(Number.POSITIVE_INFINITY)),
  nudges: fc.integer({ min: 0, max: 6 }),
  busy: fc.boolean(),
});

describe("P32: nudges are rare and polite", () => {
  it("never nudges when it should not", () => {
    fc.assert(
      fc.property(state, (s: NudgeState) => {
        const k = nudgeKind(s);
        if (s.idleMs < IDLE_MS || !s.micFree || s.pressed || s.busy || s.sinceLastMs < NUDGE_GAP_MS || s.nudges >= MAX_NUDGES) expect(k).toBeNull();
        else expect(k).toBe(s.reduced ? "text" : "gesture");
      }),
      { numRuns: runs },
    );
  });
  it("never moves with reduced motion: only words", () => {
    fc.assert(
      fc.property(state, (s: NudgeState) => {
        expect(nudgeKind({ ...s, reduced: true })).not.toBe("gesture");
      }),
      { numRuns: runs },
    );
  });
  it("one nudge looks down, points, and is back at rest at its end", () => {
    expect(gestureAt(0)).toEqual({ look: 0, point: 0, active: true });
    expect(gestureAt(1000).point).toBe(1);
    expect(gestureAt(1000).look).toBe(1);
    for (const t of [NUDGE_MS, NUDGE_MS + 1, 1e9, -1, Number.NaN]) expect(gestureAt(t)).toEqual({ look: 0, point: 0, active: false });
    fc.assert(
      fc.property(fc.double({ min: 0, max: NUDGE_MS, noNaN: true }), (t) => {
        const g = gestureAt(t);
        expect(g.look).toBeGreaterThanOrEqual(0);
        expect(g.look).toBeLessThanOrEqual(1);
        expect(g.point).toBeGreaterThanOrEqual(0);
        expect(g.point).toBeLessThanOrEqual(1);
      }),
      { numRuns: runs },
    );
  });
});

describe("P33: the ear and the fingers", () => {
  it("cups a hand only while holding, after 2 seconds of silence, never with reduced motion", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 10_000, noNaN: true }), fc.boolean(), fc.boolean(), (silent, holding, reduced) => {
        expect(cupDue(silent, holding, reduced)).toBe(holding && !reduced && silent >= SILENT_MS);
      }),
      { numRuns: runs },
    );
  });
  it("is monotone in the silence", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 10_000, noNaN: true }), fc.double({ min: 0, max: 10_000, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        if (cupDue(lo, true, false)) expect(cupDue(hi, true, false)).toBe(true);
      }),
      { numRuns: runs },
    );
  });
  it("counts the queue on at most the finger bones of one hand, none with reduced motion", () => {
    fc.assert(
      fc.property(fc.integer({ min: -3, max: 50 }), fc.integer({ min: -3, max: 50 }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(fingersFor(hi, false)).toBeGreaterThanOrEqual(fingersFor(lo, false));
        expect(fingersFor(hi, false)).toBeLessThanOrEqual(MAX_FINGERS);
        expect(fingersFor(lo, false)).toBeGreaterThanOrEqual(0);
        expect(fingersFor(hi, true)).toBe(0);
      }),
      { numRuns: runs },
    );
    expect(fingersFor(2, false)).toBe(2);
    expect(fingersFor(Number.NaN, false)).toBe(0);
  });
});

describe("P34: the secret", () => {
  it("fires on exactly the third tap inside 1.5 seconds, then starts over", () => {
    let taps: number[] = [];
    const fired: boolean[] = [];
    for (const t of [0, 400, 800, 900, 1200, 1500]) {
      const r = secretTap(taps, t);
      taps = r.taps;
      fired.push(r.fire);
    }
    expect(fired).toEqual([false, false, true, false, false, true]);
  });
  it("never fires for taps spaced the window apart", () => {
    fc.assert(
      fc.property(fc.integer({ min: 3, max: 20 }), (n) => {
        let taps: number[] = [];
        for (let i = 0; i < n; i++) {
          const r = secretTap(taps, i * SECRET_WINDOW_MS);
          expect(r.fire).toBe(false);
          taps = r.taps;
        }
      }),
      { numRuns: runs },
    );
  });
  it("fires only with three taps inside the window, for any times", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 10_000 }), { minLength: 1, maxLength: 12 }), (times) => {
        const sorted = [...times].sort((a, b) => a - b);
        let taps: number[] = [];
        for (let i = 0; i < sorted.length; i++) {
          const r = secretTap(taps, sorted[i]!);
          if (r.fire) {
            expect(i).toBeGreaterThanOrEqual(2);
            expect(sorted[i]! - sorted[i - 2]!).toBeLessThan(SECRET_WINDOW_MS);
          }
          taps = r.taps;
        }
      }),
      { numRuns: runs },
    );
  });
});
