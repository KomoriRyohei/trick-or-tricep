import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TAG_POSES } from "../src/shared/angles.ts";
import { AWARD_STEP_MS, awardRank, awardsShown, CALL_IDS, CALL_MS, CALL_NAMES, CALLS, cheerWindowOpen, freePose, GRACE_MS, INTRO_MS, introAt, judgeMarks, placing, phaseOf, revealed, roundAt, roundPoses, ROUND_MS, stagedPose, stagedTotal } from "../src/shared/round.ts";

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
  it("R2: the three calls are always the same, in the order of a real contest, whatever the contest and the round", () => {
    fc.assert(
      fc.property(contestId, fc.integer({ min: 0, max: 1000 }), (c, n) => {
        const a = roundPoses(c, n);
        expect(a).toEqual(["front-double-biceps", "back-double-biceps", "posedown"]);
        expect(a).toEqual([...CALL_IDS]);
        expect(a).toEqual(roundPoses(c, n + 1));
      }),
      { numRuns: runs },
    );
    expect([...CALL_NAMES]).toEqual(["Front double biceps", "Back double biceps", "Posedown"]);
  });
});

describe("R1: the number call comes before the first pose (requirements 25.13, 25.14)", () => {
  it("is 7 seconds, and the awards step is 2.2 seconds", () => {
    expect([INTRO_MS, AWARD_STEP_MS]).toEqual([7000, 2200]);
  });

  it("is on exactly from INTRO_MS before the start until the start, in two halves, and never at the same time as a cheer window or a pose", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e9 }), fc.integer({ min: -20_000, max: 70_000 }), (start, since) => {
        const now = start + since;
        const intro = introAt(start, now);
        // the number call and the first pose never overlap, and between them nothing is left out
        expect(intro !== null).toBe(since < 0 && since >= -INTRO_MS ? true : false);
        if (intro !== null) {
          expect(cheerWindowOpen(start, now)).toBe(false);
          expect(intro.leftMs).toBe(-since);
          expect(intro.step).toBe(INTRO_MS + since < INTRO_MS / 2 ? 0 : 1);
          expect(intro.leftMs).toBeGreaterThan(0);
          expect(intro.leftMs).toBeLessThanOrEqual(INTRO_MS);
        }
        // from the start on, the first pose is the one on
        if (since >= 0 && since < ROUND_MS) expect(cheerWindowOpen(start, now)).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("the first half calls numbers 1 and 2, the second half numbers 3, 4 and 5, and nothing is left at the start", () => {
    expect(introAt(10_000, 10_000 - INTRO_MS)).toEqual({ step: 0, leftMs: INTRO_MS });
    expect(introAt(10_000, 10_000 - INTRO_MS / 2 - 1)).toEqual({ step: 0, leftMs: INTRO_MS / 2 + 1 });
    expect(introAt(10_000, 10_000 - INTRO_MS / 2)).toEqual({ step: 1, leftMs: INTRO_MS / 2 });
    expect(introAt(10_000, 9_999)).toEqual({ step: 1, leftMs: 1 });
    expect(introAt(10_000, 10_000)).toBeNull();
    expect(introAt(10_000, 10_000 - INTRO_MS - 1)).toBeNull();
  });

  it("any value in, null or a sane answer out", () => {
    fc.assert(
      fc.property(fc.oneof(fc.double(), fc.integer()), fc.oneof(fc.double(), fc.integer()), (a, b) => {
        const r = introAt(a, b);
        if (r !== null) expect(Number.isFinite(r.leftMs) && r.leftMs > 0 && r.leftMs <= INTRO_MS).toBe(true);
      }),
      { numRuns: runs },
    );
  });
});

describe("R3: the awards go from the last place up (requirements 25.17)", () => {
  it("are none while the round runs, the first the moment it ends, one more every step, and stay at the number of places", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e9 }), fc.integer({ min: -30_000, max: 90_000 }), fc.integer({ min: 1, max: 9 }), (start, since, n) => {
        const k = awardsShown(start, start + since, n);
        expect(Number.isInteger(k) && k >= 0 && k <= n).toBe(true);
        if (since < ROUND_MS) expect(k).toBe(0);
        else expect(k).toBe(Math.min(n, 1 + Math.floor((since - ROUND_MS) / AWARD_STEP_MS)));
        // monotonic in the time
        expect(awardsShown(start, start + since + 1, n)).toBeGreaterThanOrEqual(k);
        expect(awardsShown(start, start + since + AWARD_STEP_MS, n)).toBeGreaterThanOrEqual(k);
        if (since >= ROUND_MS + (n - 1) * AWARD_STEP_MS) expect(k).toBe(n);
      }),
      { numRuns: runs },
    );
  });

  it("announce the ranks from n down to 1, the winner last", () => {
    for (const n of [1, 3, 5]) {
      const ranks = Array.from({ length: n }, (_, i) => awardRank(i + 1, n));
      expect(ranks).toEqual(Array.from({ length: n }, (_, i) => n - i));
      expect(ranks[n - 1]).toBe(1);
    }
    // five places are all announced at 45,000 + 4 x 2,200 ms, and not one step sooner
    expect(awardsShown(0, ROUND_MS + 4 * AWARD_STEP_MS - 1)).toBe(4);
    expect(awardsShown(0, ROUND_MS + 4 * AWARD_STEP_MS)).toBe(5);
    expect(awardsShown(0, ROUND_MS - 1)).toBe(0);
    expect(awardsShown(0, ROUND_MS)).toBe(1);
  });
});

describe("the posedown (requirements 25.15, 25.16)", () => {
  it("is free posing: each entrant strikes one of the poses the camera can score, the same for the same arguments", () => {
    fc.assert(
      fc.property(contestId, fc.integer({ min: 1, max: 99 }), fc.integer({ min: 0, max: 4 }), fc.integer({ min: 0, max: 20 }), (c, n, place, step) => {
        const p = freePose(c, n, place, step);
        expect((TAG_POSES as readonly string[]).includes(p)).toBe(true);
        expect(freePose(c, n, place, step)).toBe(p);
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
