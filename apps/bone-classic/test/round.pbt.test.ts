import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { POSES } from "../src/shared/poses.ts";
import { CALL_MS, CALLS, cheerWindowOpen, GRACE_MS, judgeMarks, placing, phaseOf, revealed, roundAt, roundPoses, ROUND_MS, stagedPose, stagedTotal } from "../src/shared/round.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const contestId = fc.stringMatching(/^[a-z0-9]{4,12}$/);

describe("H8: the round clock (requirements 23.19, 23.20)", () => {
  it("is three calls of 15 seconds, 45 in all", () => {
    expect([CALLS, CALL_MS, ROUND_MS]).toEqual([3, 15_000, 45_000]);
  });
  it("gives call 0 to 2 and the phases in order inside a call, and is over from 45,000 ms on", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000 }), fc.integer({ min: 0, max: 1e9 }), (since, start) => {
        const r = roundAt(start, start + since);
        expect(r.running).toBe(since < ROUND_MS);
        expect(r.call).toBe(Math.min(2, Math.floor(since / CALL_MS)));
        expect(r.leftMs).toBe(Math.max(0, ROUND_MS - since));
        if (r.running) expect(r.msInCall).toBe(since % CALL_MS);
      }),
      { numRuns: runs },
    );
  });
  it("the phases follow each other in order and cover the whole call", () => {
    const order = ["call", "hold", "react", "score"];
    let last = -1;
    for (let ms = 0; ms < CALL_MS; ms += 50) {
      const i = order.indexOf(phaseOf(ms));
      expect(i).toBeGreaterThanOrEqual(last);
      last = i;
    }
    expect(phaseOf(0)).toBe("call");
    expect(phaseOf(CALL_MS - 1)).toBe("score");
  });
  it("the judges REACT before the scores are held up: the reveal comes after the hold and the 1.2 s reaction", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 }), fc.integer({ min: 0, max: 50_000 }), (call, since) => {
        const start = 1000;
        const t = start + since;
        if (revealed(call, start, t)) expect(since - call * CALL_MS).toBeGreaterThanOrEqual(11_200);
        // while the phase is `react` or earlier nothing of that call is revealed
        const r = roundAt(start, t);
        if (r.running && r.call === call && r.phase !== "score") expect(revealed(call, start, t)).toBe(false);
      }),
      { numRuns: runs },
    );
  });
  it("three different poses from the fixed list, a function of the contest and the round", () => {
    fc.assert(
      fc.property(contestId, fc.integer({ min: 0, max: 1000 }), (c, n) => {
        const a = roundPoses(c, n);
        expect(a).toEqual(roundPoses(c, n));
        expect(a.length).toBe(3);
        expect(new Set(a).size).toBe(3);
        for (const id of a) expect(POSES.some((p) => p.id === id)).toBe(true);
      }),
      { numRuns: runs },
    );
  });
});

describe("the cheer window (requirements 23.27)", () => {
  it("is open from the start to 2 seconds after the round and closed otherwise", () => {
    fc.assert(
      fc.property(fc.integer({ min: -10_000, max: 100_000 }), (since) => {
        expect(cheerWindowOpen(5000, 5000 + since)).toBe(since >= 0 && since < ROUND_MS + GRACE_MS);
      }),
      { numRuns: runs },
    );
  });
});

describe("staged numbers (requirements 23.23, 23.30)", () => {
  it("are whole numbers from 40 to 85, a function of their arguments, and the total of three calls", () => {
    fc.assert(
      fc.property(contestId, fc.integer({ min: 1, max: 99 }), fc.integer({ min: 0, max: 4 }), fc.integer({ min: 0, max: 99 }), (c, n, place, fence) => {
        for (let call = 0; call < 3; call++) {
          const s = stagedPose(c, n, place, fence, call);
          expect(Number.isInteger(s) && s >= 40 && s <= 85).toBe(true);
          expect(stagedPose(c, n, place, fence, call)).toBe(s);
        }
        const t = stagedTotal(c, n, place, fence);
        expect(t).toBe(stagedPose(c, n, place, fence, 0) + stagedPose(c, n, place, fence, 1) + stagedPose(c, n, place, fence, 2));
      }),
      { numRuns: runs },
    );
  });
});

describe("H15: the placing (requirements 23.24)", () => {
  const entry = fc.record({ real: fc.integer({ min: 0, max: 500 }), staged: fc.integer({ min: 0, max: 255 }), house: fc.boolean() });
  it("orders the five by total, highest first, a tie by the lower place, every place once", () => {
    fc.assert(
      fc.property(fc.array(entry, { minLength: 5, maxLength: 5 }), (es) => {
        const p = placing(es.map((e, i) => ({ place: i, name: `n${i}`, ...e })));
        expect(p.map((x) => x.place).sort()).toEqual([0, 1, 2, 3, 4]);
        for (let i = 1; i < p.length; i++) {
          expect(p[i - 1]!.total).toBeGreaterThanOrEqual(p[i]!.total);
          if (p[i - 1]!.total === p[i]!.total) expect(p[i - 1]!.place).toBeLessThan(p[i]!.place);
        }
        for (const x of p) expect(x.total).toBe(x.real + x.staged);
      }),
      { numRuns: runs },
    );
  });
  it("any value in, a number out", () => {
    fc.assert(fc.property(fc.double(), fc.double(), (a, b) => {
      const [x] = placing([{ place: 0, name: "a", house: false, real: a, staged: b }]);
      expect(Number.isInteger(x!.total) && x!.total >= 0).toBe(true);
    }), { numRuns: runs });
  });
});

describe("the three judges' marks (requirements 23.22)", () => {
  it("are 0 to 100; the first scores only the pose; the swayed one follows the crowd; the old one takes the middle", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), (p, c) => {
        const m = judgeMarks(p, c);
        expect(m.mirror).toBe(p);
        for (const v of [m.mirror, m.echo, m.old]) expect(v >= 0 && v <= 100 && Number.isInteger(v)).toBe(true);
        expect(judgeMarks(p, Math.min(100, c + 10)).echo).toBeGreaterThanOrEqual(m.echo);
        expect(judgeMarks(Math.min(100, p + 10), c).mirror).toBeGreaterThanOrEqual(m.mirror);
      }),
      { numRuns: runs },
    );
  });
});
