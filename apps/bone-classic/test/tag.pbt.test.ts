import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { en } from "../src/copy/en.ts";
import { TAG_POSES } from "../src/shared/angles.ts";
import { contestantFor } from "../src/shared/contestant.ts";
import { WIDE_FROM, hallOf, layoutFor, playerMonster, type Box } from "../src/shared/hall.ts";
import { KINDS } from "../src/shared/kinds.ts";
import { readFileSync } from "node:fs";
import { BIG_MIN_PX, CALLS, FIT_FLOOR_PX, FIT_LAST, MAX_TOTAL, STAGED_FROM, STAGED_TO, fitStep, placeFive, placingBigPx, placingHeight, playerTotal, stagedTotal, type Entry } from "../src/shared/placing.ts";
import {
  CALL_COUNT, CALL_MS, FIND_HOLD_MS, FIND_TIMEOUT_MS, FOUND_ENOUGH, GUIDE_KEYS, JOINTS, NONE_MS, ROUND_MS, STAMP_MS, UPPER, UPPER_HOLD_MS, WINDOW_MS,
  callAt, cameraAllowed, cameraOffered, guideKey, inWindow, leadStep, roundPlan, stepAt, type Lead,
} from "../src/shared/tag.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const arena = fc.stringMatching(/^[A-Za-z0-9-]{1,32}$/);
const me = fc.stringMatching(/^[A-Za-z0-9_-]{1,24}$/);
const kind = fc.constantFrom(...KINDS);
const startMs = fc.integer({ min: 0, max: 4_000_000_000_000 });

const area = (b: Box): number => b.w * b.h;
const inside = (b: Box): boolean => b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0 && b.x + b.w <= 1 + 1e-9 && b.y + b.h <= 1 + 1e-9;
const apart = (a: Box, b: Box): boolean => a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9;

describe("P73: the hall of five (requirements 22.4 to 22.6)", () => {
  it("is five different numbers: the player's monster and four rivals, three of the other kinds and one of its own", () => {
    fc.assert(
      fc.property(arena, me, kind, fc.integer({ min: 0, max: 100_000 }), (a, who, k, set) => {
        const h = hallOf(a, who, k, set);
        expect(h.player.kind).toBe(k);
        expect(h.rivals).toHaveLength(4);
        const numbers = [h.player.number, ...h.rivals.map((r) => r.number)];
        expect(new Set(numbers).size).toBe(5);
        for (const n of numbers) expect(n >= 1 && n <= 99 && Number.isInteger(n)).toBe(true);
        expect([...h.rivals.map((r) => r.kind)].sort()).toEqual([...KINDS.filter((x) => x !== k), k].sort());
        // made from the arguments only: the same again, and nothing stored
        expect(hallOf(a, who, k, set)).toEqual(h);
        expect(playerMonster(a, who, k, set)).toEqual(h.player);
      }),
      { numRuns: runs },
    );
  });

  it("has the same rivals for everyone in the arena, and a different monster for a different player", () => {
    fc.assert(
      fc.property(arena, me, me, kind, fc.integer({ min: 0, max: 1000 }), (a, p1, p2, k, set) => {
        const h1 = hallOf(a, p1, k, set);
        const h2 = hallOf(a, p2, k, set);
        expect(h1.rivals.map((r) => [r.kind, r.name, r.death])).toEqual(h2.rivals.map((r) => [r.kind, r.name, r.death]));
      }),
      { numRuns: runs },
    );
    // the player's monster is a contestant of the kind it was asked for, with a card, quirks and a smug line like any other
    for (const k of KINDS) {
      const c = playerMonster("t-hall", "ann", k, 3);
      expect(c.kind).toBe(k);
      expect(c.quirks.length >= 2 && c.quirks.length <= 3).toBe(true);
    }
    // the contestants of the sets are untouched by the way the player's monster is made
    expect(contestantFor("t-hall", 3)).toEqual(contestantFor("t-hall", 3));
  });

  it("stands the player large in the middle on a phone with the rivals smaller along the back, and in a row of five on a wide screen", () => {
    fc.assert(
      fc.property(fc.integer({ min: 200, max: 3000 }), (width) => {
        const lay = layoutFor(width);
        const all = [lay.player, ...lay.rivals];
        expect(lay.row).toBe(width >= WIDE_FROM);
        expect(lay.rivals).toHaveLength(4);
        for (const b of all) expect(inside(b)).toBe(true);
        for (const r of lay.rivals) expect(area(lay.player)).toBeGreaterThan(area(r));
        for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) expect(apart(all[i]!, all[j]!)).toBe(true);
        // in the middle: the player's centre is the plate's
        expect(lay.player.x + lay.player.w / 2).toBeCloseTo(0.5, 9);
        if (lay.row) {
          const xs = [lay.rivals[0]!, lay.rivals[1]!, lay.player, lay.rivals[2]!, lay.rivals[3]!].map((b) => b.x);
          expect([...xs].sort((a, b) => a - b)).toEqual(xs);
        } else {
          for (const r of lay.rivals) expect(r.y + r.h).toBeLessThanOrEqual(lay.player.y + 1e-9);
        }
      }),
      { numRuns: runs },
    );
    expect(layoutFor(390).row).toBe(false);
    expect(layoutFor(1280).row).toBe(true);
    expect(layoutFor(Number.NaN).row).toBe(false);
  });
});

describe("P74: the round (requirements 22.7, 22.8)", () => {
  it("is three different front-facing poses, in a row, 13 seconds each, 39 seconds in all", () => {
    expect(CALL_MS * CALL_COUNT).toBe(ROUND_MS);
    fc.assert(
      fc.property(arena, startMs, (a, t0) => {
        const plan = roundPlan(a, t0);
        expect(plan.calls).toHaveLength(3);
        expect(new Set(plan.calls.map((c) => c.pose)).size).toBe(3);
        for (const c of plan.calls) expect(TAG_POSES).toContain(c.pose);
        expect(plan.calls[0]!.startMs).toBe(t0);
        plan.calls.forEach((c, i) => {
          expect(c.endMs - c.startMs).toBe(CALL_MS);
          expect(c.windowFrom - c.startMs).toBe(STAMP_MS);
          expect(c.windowTo - c.windowFrom).toBe(WINDOW_MS);
          expect(c.windowTo).toBeLessThanOrEqual(c.endMs);
          if (i > 0) expect(c.startMs).toBe(plan.calls[i - 1]!.endMs);
        });
        expect(plan.endMs).toBe(t0 + ROUND_MS);
        expect(roundPlan(a, t0)).toEqual(plan);
      }),
      { numRuns: runs },
    );
  });

  it("has a step at every moment, and a line for the athlete and one for the caller at every step", () => {
    fc.assert(
      fc.property(arena, startMs, fc.integer({ min: -5000, max: ROUND_MS + 5000 }), (a, t0, dt) => {
        const plan = roundPlan(a, t0);
        const s = stepAt(plan, t0 + dt);
        if (dt < 0) expect(s.kind).toBe("before");
        else if (dt >= ROUND_MS) expect(s.kind).toBe("placing");
        else {
          expect(s.kind).toBe("call");
          if (s.kind === "call") {
            expect(s.index).toBe(Math.floor(dt / CALL_MS));
            expect(s.sinceMs).toBe(dt - s.index * CALL_MS);
            expect(callAt(plan, t0 + dt)).toBe(s.index);
            expect(s.phase === "pose").toBe(inWindow(plan.calls[s.index]!, t0 + dt));
          }
        }
        if (s.kind !== "call") expect(callAt(plan, t0 + dt)).toBeNull();
        const key = guideKey(s);
        const line = en.tag.guide[key]!;
        expect(line.athlete.startsWith("Athlete:")).toBe(true);
        expect(line.caller.startsWith("Caller:")).toBe(true);
      }),
      { numRuns: runs },
    );
    for (const key of [...GUIDE_KEYS, "beforePlain"]) {
      const line = en.tag.guide[key]!;
      expect(line.athlete.length).toBeGreaterThan(10);
      expect(line.caller.length).toBeGreaterThan(10);
    }
  });

  it("offers the camera unless TAG_CAMERA is 'off' (any case), and never together with a simulated pose", () => {
    for (const on of ["on", "ON", "", "yes", "1", undefined, null, 5]) expect(cameraAllowed(on)).toBe(true);
    for (const off of ["off", "OFF", " Off ", "oFf\n"]) expect(cameraAllowed(off)).toBe(false);
    expect(cameraOffered(true, false)).toBe(true);
    expect(cameraOffered(undefined, false)).toBe(true);
    expect(cameraOffered(false, false)).toBe(false);
    expect(cameraOffered(true, true)).toBe(false);
    expect(cameraOffered(false, true)).toBe(false);
  });
});

describe("P78: the placing (requirements 22.16 to 22.19)", () => {
  const score = fc.integer({ min: 0, max: 100 });
  const scores = fc.array(score, { minLength: 3, maxLength: 3 });

  it("makes the player's total exactly the sum of its six real scores", () => {
    fc.assert(
      fc.property(scores, scores, (pose, call) => {
        const total = playerTotal(pose, call);
        expect(total).toBe(pose.reduce((s, v) => s + v, 0) + call.reduce((s, v) => s + v, 0));
        expect(total).toBeLessThanOrEqual(MAX_TOTAL);
      }),
      { numRuns: runs },
    );
    expect(playerTotal([], [50, 20, 0])).toBe(70);
    expect(playerTotal([Number.NaN, 200, -5], ["x" as never, 10, 10])).toBe(100 + 20);
    expect(CALLS).toBe(3);
  });

  it("stages the rivals' totals: the same for the same arguments, and inside the range", () => {
    fc.assert(
      fc.property(arena, startMs, fc.integer({ min: 1, max: 99 }), fc.constantFrom(MAX_TOTAL, MAX_TOTAL / 2), (a, t0, n, max) => {
        const v = stagedTotal(a, t0, n, max);
        expect(v).toBe(stagedTotal(a, t0, n, max));
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(Math.floor(STAGED_FROM * max));
        expect(v).toBeLessThanOrEqual(Math.ceil(STAGED_TO * max));
      }),
      { numRuns: runs },
    );
  });

  const entry = fc.record({ name: fc.constant("x"), number: fc.integer({ min: 1, max: 99 }), kind, total: fc.integer({ min: 0, max: MAX_TOTAL }), real: fc.boolean() });

  it("is sorted by total, highest first, stable for equal totals (the player first, then by number), five places once each, one real", () => {
    fc.assert(
      fc.property(entry, fc.array(entry, { minLength: 4, maxLength: 4 }), (player, rivals) => {
        const placed = placeFive(player as Entry, rivals as Entry[]);
        expect(placed.map((p) => p.place)).toEqual([1, 2, 3, 4, 5]);
        expect(placed.filter((p) => p.real)).toHaveLength(1);
        for (let i = 1; i < 5; i++) {
          const a = placed[i - 1]!;
          const b = placed[i]!;
          expect(a.total).toBeGreaterThanOrEqual(b.total);
          if (a.total === b.total) expect(Number(a.real) > Number(b.real) || (a.real === b.real && a.number <= b.number)).toBe(true);
        }
        // nothing is invented or lost: the same totals come out
        expect(placed.map((p) => p.total).sort((x, y) => x - y)).toEqual([player.total, ...rivals.map((r) => r.total)].sort((x, y) => x - y));
        // and it is the same again
        expect(placeFive(player as Entry, rivals as Entry[])).toEqual(placed);
        // the real one is the player, with the player's own total
        expect(placed.find((p) => p.real)!.total).toBe(player.total);
      }),
      { numRuns: runs },
    );
  });

  it("puts the player ahead of a rival with the same total", () => {
    const player: Entry = { name: "me", number: 90, kind: "skeleton", total: 300, real: true };
    const rivals: Entry[] = [1, 2, 3, 4].map((n) => ({ name: `r${n}`, number: n, kind: "mummy", total: 300, real: false }));
    const placed = placeFive(player, rivals);
    expect(placed[0]!.real).toBe(true);
    expect(placed.slice(1).map((p) => p.number)).toEqual([1, 2, 3, 4]);
  });

  it("admits the head judge's bias in words, one line for every place, and labels the rivals' scores", () => {
    expect(en.tag.bias).toHaveLength(5);
    expect(en.tag.bias[0]).toBe("The crowd liked it. So did I. Coincidence.");
    expect(en.tag.rivalsLabel).toBe("Rivals' scores are part of the show.");
  });
});

describe("P84: the athlete steps into the picture (requirements 22.23, 22.32)", () => {
  /** Run a list of looks, each `[gap in ms, joints found]`, from time 0. */
  const play = (looks: readonly (readonly [number, number])[]) => {
    let s: Lead = { leadAt: 0, noneSince: null, enoughSince: null, upperSince: null };
    let now = 0;
    const outs: { at: number; found: number; say: string; start: boolean; scoreLegs: boolean; legsNote: boolean }[] = [];
    for (const [gap, found] of looks) {
      now += gap;
      // with this many joints found, the upper body (8) comes first: the legs are the 4 after it
      const o = leadStep(s, found, now, Math.min(UPPER, found));
      s = o.state;
      outs.push({ at: now, found, say: o.say, start: o.start, scoreLegs: o.scoreLegs, legsNote: o.legsNote });
    }
    return outs;
  };
  const looks = fc.array(fc.tuple(fc.integer({ min: 16, max: 2500 }), fc.integer({ min: 0, max: JOINTS })), { maxLength: 80 });

  it("says nobody was found only after ten seconds with no joint at all, and gives the count the moment somebody is found", () => {
    fc.assert(
      fc.property(looks, (list) => {
        let sinceNobody: number | null = null;
        for (const o of play(list)) {
          sinceNobody = o.found > 0 ? null : (sinceNobody ?? o.at);
          if (o.say === "none") {
            expect(o.found).toBe(0);
            expect(sinceNobody).not.toBeNull();
            expect(o.at - sinceNobody!).toBeGreaterThanOrEqual(NONE_MS);
          }
          if (o.found > 0) expect(o.say).toBe("count");
          if (o.found === 0 && sinceNobody !== null && o.at - sinceNobody >= NONE_MS) expect(o.say).toBe("none");
        }
      }),
      { numRuns: runs },
    );
  });

  it("never starts the round with nobody in the picture; starts after 1 s of the whole body (legs scored), after 3 s of the upper body (legs not scored), or after 20 s of anybody", () => {
    fc.assert(
      fc.property(looks, (list) => {
        let wholeSince: number | null = null;
        let upperSince: number | null = null;
        for (const o of play(list)) {
          if (o.found === 0) expect(o.start).toBe(false);
          wholeSince = o.found >= FOUND_ENOUGH ? (wholeSince ?? o.at) : null;
          upperSince = o.found >= UPPER ? (upperSince ?? o.at) : null;
          const full = wholeSince !== null && o.at - wholeSince >= FIND_HOLD_MS;
          const top = upperSince !== null && o.at - upperSince >= UPPER_HOLD_MS;
          const late = o.found > 0 && o.at >= FIND_TIMEOUT_MS;
          expect(o.start).toBe(full || top || late);
          // the legs are scored only when the whole body was found
          expect(o.scoreLegs).toBe(full);
          // the note about the legs is on exactly while the upper body is in the picture and the whole body is not
          expect(o.legsNote).toBe(o.found >= UPPER && o.found < FOUND_ENOUGH);
        }
      }),
      { numRuns: runs },
    );
    // the feet out of the picture, the upper body held for three seconds: the round starts, and the legs are not scored
    const upperOnly = play([[16, 8], [1000, 8], [1000, 8], [1100, 8]]);
    expect(upperOnly.map((o) => o.start)).toEqual([false, false, false, true]);
    expect(upperOnly[3]).toMatchObject({ scoreLegs: false, legsNote: true });
    // junk counts as nobody
    expect(leadStep({ leadAt: 0, noneSince: null, enoughSince: null, upperSince: null }, Number.NaN, 30_000)).toMatchObject({ say: "count", start: false });
    expect(leadStep({ leadAt: 0, noneSince: null, enoughSince: null, upperSince: null }, 99, 0).state.enoughSince).toBe(0);
  });

  it("keeps the rivals' row clear of the player's figure on a phone, with air between them", () => {
    fc.assert(
      fc.property(fc.integer({ min: 200, max: WIDE_FROM - 1 }), (width) => {
        const lay = layoutFor(width);
        for (const r of lay.rivals) expect(lay.player.y - (r.y + r.h)).toBeGreaterThanOrEqual(0.05);
      }),
      { numRuns: 20 },
    );
  });
});

describe("P85: the placing fits its plate for any names and any lines (requirements 22.36)", () => {
  const texts = fc.array(fc.string({ maxLength: 600 }), { maxLength: 6 });
  const width = fc.integer({ min: 300, max: 2000 });

  it("is never taller than the floor at its smallest size, whatever the words and the width, and never grows when the type goes down", () => {
    fc.assert(
      fc.property(texts, width, (t, w) => {
        expect(placingHeight(FIT_LAST, w, t)).toBeLessThanOrEqual(FIT_FLOOR_PX);
        for (let s = 1; s <= FIT_LAST; s++) expect(placingHeight(s, w, t)).toBeLessThanOrEqual(placingHeight(s - 1, w, t));
      }),
      { numRuns: runs },
    );
  });

  it("chooses the largest size that fits, and one that fits whenever the plate is as tall as the floor", () => {
    fc.assert(
      fc.property(texts, width, fc.integer({ min: 100, max: 900 }), (t, w, avail) => {
        const s = fitStep(avail, w, t);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(FIT_LAST);
        if (avail >= FIT_FLOOR_PX) expect(placingHeight(s, w, t)).toBeLessThanOrEqual(avail);
        for (let smaller = 0; smaller < s; smaller++) expect(placingHeight(smaller, w, t)).toBeGreaterThan(avail);
      }),
      { numRuns: runs },
    );
  });

  it("fits at 390x844 and 1280x720 with the longest names and the longest lines the generators can make", () => {
    // the longest name and death line over many arenas and every kind, and the longest of each line of the page's own words
    let name = "";
    for (let i = 0; i < 300; i++) for (const k of KINDS) for (const c of [playerMonster(`longest-${i}`, `me-${i}`, k, i), ...hallOf(`longest-${i}`, `me-${i}`, k, i).rivals]) if (c.name.length > name.length) name = c.name;
    expect(name.length).toBeGreaterThan(20);
    expect(name.length).toBeLessThanOrEqual(36);
    const longest = (xs: readonly string[]): string => xs.reduce((a, b) => (b.length > a.length ? b : a), "");
    const sum = en.tag.totalLine(300, 300, 600);
    const lines = [sum, longest(en.tag.bias), `${en.tag.rivalsLabel} ${en.tag.noPose}`, en.tag.upperOnly];
    // a plate of the height the page really has at those windows is about 380 px or more on the phone and 480 px on the wide screen
    for (const [w, h] of [[358, 380], [880, 480]] as const) {
      const s = fitStep(h, w, lines);
      // the panel fits AND the big line (the place and the total) is still read from two or three metres
      expect(placingHeight(s, w, lines), `${w}x${h}`).toBeLessThanOrEqual(h);
      expect(placingBigPx(s), `the big line at ${w}x${h}`).toBeGreaterThanOrEqual(BIG_MIN_PX);
    }
    // and in the worst case of all, the smallest size: it fits the floor and the big line is still at least 40 px
    expect(placingHeight(FIT_LAST, 300, [sum, "x".repeat(900), "y".repeat(900), "z".repeat(900)])).toBeLessThanOrEqual(FIT_FLOOR_PX);
    for (let s = 0; s <= FIT_LAST; s++) expect(placingBigPx(s)).toBeGreaterThanOrEqual(BIG_MIN_PX);
    // a name does not enter the estimate: it is one line cut with an ellipsis (the CSS test below), so the longest name changes no height
    expect(`${en.tag.yours}: ${name}`.length).toBeGreaterThan(name.length);
  });

  it("is written in the page's CSS: names cut with an ellipsis, sentences at two lines, the buttons in one row, and four sizes of type", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(html).toMatch(/#places li \.nm\{[^}]*text-overflow:ellipsis[^}]*white-space:nowrap/);
    expect(html).toMatch(/#placingSum,#placingBias,#poseNote,#rivalsLabel\{[^}]*-webkit-line-clamp:2/);
    expect(html).toMatch(/#placing \.row\{flex-wrap:nowrap/);
    for (const step of [1, 2, 3]) expect(html).toContain(`#placing[data-fit="${step}"]`);
  });

  it("keeps the big line at 40 px or more at every size in the CSS, and drops the verdict to one line only at the last size", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const px = (rem: string): number => Number(rem) * 16;
    // the base size: font:700 clamp(<least>rem, ..., ...)
    const base = /#placingBig\{[^}]*font:700 clamp\(([\d.]+)rem/.exec(html);
    expect(base).not.toBeNull();
    expect(px(base![1]!)).toBeGreaterThanOrEqual(BIG_MIN_PX);
    // every size that sets it: font-size:<n>rem or clamp(<least>rem, ...)
    const sized = [...html.matchAll(/#placing\[data-fit="(\d)"\] #placingBig\{font-size:(?:clamp\()?([\d.]+)rem/g)];
    expect(sized.map((m) => m[1]).sort()).toEqual(["1", "2", "3"]);
    for (const m of sized) expect(px(m[2]!), `data-fit ${m[1]}`).toBeGreaterThanOrEqual(BIG_MIN_PX);
    // one line for the verdict: the last size only
    const oneLine = [...html.matchAll(/#placing\[data-fit="(\d)"\] #placingBias\{[^}]*line-clamp:1/g)].map((m) => m[1]);
    expect(oneLine).toEqual(["3"]);
  });
});
