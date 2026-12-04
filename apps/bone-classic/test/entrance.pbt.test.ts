import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CALL_MS, DROP_MS, ENTRANCE_MS, GLANCE_AFTER_MS, GLANCE_EVERY_MS, GLANCE_MS, GLINT_MS, POP_AT, TUCK_END, callAt, callText, dropAt, entranceAt, entranceSince, glanceAt, glintAt, ribPopAt, swayAt,
} from "../src/shared/entrance.ts";
import { POSES, POSE_MS, SET_MS, poseAt } from "../src/shared/poses.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const anyTime = fc.double({ min: 0, max: 1e9, noNaN: true });

describe("P42: the entrance", () => {
  it("runs for 3,000 ms from the start of every set and is over after", () => {
    fc.assert(
      fc.property(fc.nat({ max: 100_000 }), fc.integer({ min: 0, max: SET_MS - 1 }), (set, ms) => {
        const t = set * SET_MS + ms;
        const since = entranceSince(t, null, null);
        if (ms < ENTRANCE_MS) expect(since).toBe(ms);
        else expect(since).toBeNull();
      }),
      { numRuns: runs },
    );
  });

  it("starts again when the page first shows the stage, the latest start wins, and a skip ends it", () => {
    fc.assert(
      fc.property(fc.nat({ max: 100_000 }), fc.integer({ min: 4000, max: SET_MS - 4000 }), fc.integer({ min: 0, max: ENTRANCE_MS - 1 }), (set, shown, ms) => {
        const shownAt = set * SET_MS + shown;
        expect(entranceSince(shownAt + ms, shownAt, null)).toBe(ms);
        expect(entranceSince(shownAt + ENTRANCE_MS, shownAt, null)).toBeNull();
        // a skip at or after the start ends it; a skip before it does not
        expect(entranceSince(shownAt + ms, shownAt, shownAt + ms)).toBeNull();
        expect(entranceSince(shownAt + ms, shownAt, shownAt - 1)).toBe(ms);
        // a page shown a little after a set began: the later start wins
        const near = set * SET_MS + 1000;
        expect(entranceSince(near + 500, near, null)).toBe(500);
        // a skip in the old entrance does not skip the next set's
        expect(entranceSince((set + 1) * SET_MS + 10, null, set * SET_MS + 5)).toBe(10);
      }),
      { numRuns: runs },
    );
  });

  it("brings the skeleton up from dark, never down, pins the card at the end, and keeps every value in 0..1", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: ENTRANCE_MS - 1e-6, noNaN: true }), fc.double({ min: 0, max: ENTRANCE_MS - 1e-6, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const x = entranceAt(lo, false);
        const y = entranceAt(hi, false);
        expect(y.skeleton).toBeGreaterThanOrEqual(x.skeleton - 1e-9);
        expect(y.card).toBeGreaterThanOrEqual(x.card - 1e-9);
        for (const v of [x, y]) {
          expect(v.active).toBe(true);
          for (const n of [v.skeleton, v.text, v.card]) expect(n >= 0 && n <= 1).toBe(true);
          expect(v.cardDy).toBeLessThanOrEqual(0);
        }
        if (lo < 2300) expect(x.card).toBe(0);
      }),
      { numRuns: runs },
    );
    expect(entranceAt(0, false)).toMatchObject({ phase: "dark", skeleton: 0, text: 0, card: 0 });
    expect(entranceAt(900, false).skeleton).toBeGreaterThan(0);
    expect(entranceAt(900, false).text).toBe(1);
    expect(entranceAt(2999, false).card).toBeGreaterThan(0.9);
    expect(entranceAt(ENTRANCE_MS, false)).toMatchObject({ active: false, skeleton: 1, text: 0, card: 1, cardDy: 0 });
    expect(entranceAt(null, false).active).toBe(false);
  });

  it("with reduced motion nothing dims and nothing fades: the words and the card are steady for 3 seconds", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: ENTRANCE_MS - 1e-6, noNaN: true }), (since) => {
        expect(entranceAt(since, true)).toEqual({ active: true, phase: "pinned", skeleton: 1, text: 1, card: 1, cardDy: 0 });
      }),
      { numRuns: runs },
    );
    expect(entranceAt(ENTRANCE_MS, true).text).toBe(0);
  });
});

describe("P43: the pose call", () => {
  it("is on exactly in the last second, names the next pose with an exclamation mark, and wraps", () => {
    fc.assert(
      fc.property(anyTime, fc.boolean(), (t, reduced) => {
        const { index, msLeft } = poseAt(t);
        const c = callAt(t, reduced);
        expect(c.active).toBe(msLeft <= CALL_MS);
        if (c.active) {
          expect(c.text).toBe(callText(POSES[(index + 1) % POSES.length]!.name));
          expect(c.text.endsWith("!")).toBe(true);
          expect(c.opacity >= 0 && c.opacity <= 1).toBe(true);
          expect(c.scale >= 1 && c.scale <= 1.25).toBe(true);
          if (reduced) expect([c.scale, c.opacity]).toEqual([1, 1]);
        }
      }),
      { numRuns: runs },
    );
    expect(callText("Front double biceps")).toBe("Front Double Biceps!");
    expect(callAt(7 * POSE_MS + 7500, false).text).toBe("Front Double Biceps!");
    expect(callAt(7 * POSE_MS + 6000, false).active).toBe(false);
    expect(callAt(0, false).active).toBe(false);
  });
});

describe("P51: the glint of metal and the glance at a quirk", () => {
  it("glints once every 3.4 seconds and rests at the floor between", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e8, noNaN: true }), (t) => {
        const g = glintAt(t, false);
        expect(g >= 0.15 && g <= 1).toBe(true);
        expect(Math.abs(glintAt(t + GLINT_MS, false) - g)).toBeLessThan(1e-3);
      }),
      { numRuns: runs },
    );
    const samples = Array.from({ length: GLINT_MS / 20 }, (_, i) => glintAt(7 * GLINT_MS + i * 20, false));
    expect(samples.some((v) => v > 0.9)).toBe(true);
    expect(samples.filter((v) => v === 0.15).length / samples.length).toBeGreaterThan(0.7);
    expect(glintAt(12345, true)).toBe(1);
  });

  it("glances only after 9 seconds of idleness, never with reduced motion, 2.2 s in every 8 s, at each quirk in turn", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e6, noNaN: true }), fc.integer({ min: 1, max: 3 }), (idle, count) => {
        const g = glanceAt(idle, count, false);
        expect(glanceAt(idle, count, true).active).toBe(false);
        if (idle < GLANCE_AFTER_MS) expect(g.active).toBe(false);
        else expect(g.active).toBe((idle - GLANCE_AFTER_MS) % GLANCE_EVERY_MS < GLANCE_MS);
        expect(g.index >= 0 && g.index < count).toBe(true);
      }),
      { numRuns: runs },
    );
    expect(glanceAt(GLANCE_AFTER_MS + 100, 3, false)).toEqual({ active: true, index: 0 });
    expect(glanceAt(GLANCE_AFTER_MS + GLANCE_EVERY_MS + 100, 3, false)).toEqual({ active: true, index: 1 });
    expect(glanceAt(GLANCE_AFTER_MS + 2 * GLANCE_EVERY_MS + 100, 2, false)).toEqual({ active: true, index: 0 });
    expect(glanceAt(GLANCE_AFTER_MS + 5000, 3, false).active).toBe(false);
    expect(glanceAt(20000, 0, false).active).toBe(false);
    expect(glanceAt(Number.NaN, 3, false).active).toBe(false);
  });
});

describe("P44: props and acts move politely", () => {
  it("keeps drops, sway, glint and the popped rib in bounds, and still with reduced motion", () => {
    fc.assert(
      fc.property(anyTime, fc.integer({ min: 0, max: 3 }), (t, i) => {
        const d = dropAt(t, i, 4, false);
        expect(d.progress >= 0 && d.progress <= 1).toBe(true);
        expect(d.opacity >= 0 && d.opacity <= 1).toBe(true);
        expect(dropAt(t, i, 4, true)).toEqual(dropAt(t + 12345, i, 4, true));
        expect(Math.abs(swayAt(t, false))).toBeLessThanOrEqual(6);
        expect(swayAt(t, true)).toBe(0);
        const g = glintAt(t, false);
        expect(g >= 0.15 && g <= 1).toBe(true);
        expect(glintAt(t, true)).toBe(1);
      }),
      { numRuns: runs },
    );
    expect(DROP_MS).toBeGreaterThan(0);
  });

  it("pops a rib out about 1.2 s into the pose and tucks it back by 3.6 s; never with reduced motion", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 8000, noNaN: true }), (s) => {
        const p = ribPopAt(s, false);
        expect(p.dx >= 0 && p.dx <= 7 && p.dy >= 0 && p.dy <= 4 && p.rot >= 0 && p.rot <= 12).toBe(true);
        if (s < POP_AT || s >= TUCK_END) expect(p).toEqual({ dx: 0, dy: 0, rot: 0 });
        expect(ribPopAt(s, true)).toEqual({ dx: 0, dy: 0, rot: 0 });
      }),
      { numRuns: runs },
    );
    expect(ribPopAt(2000, false).dx).toBe(7);
  });
});
