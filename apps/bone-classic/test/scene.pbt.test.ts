import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ENTRANTS, MAX_SEATED, MONITOR_BOX, ordinal, placeLine, placingHtml, placingRows, SEAT_PARTS, SEAT_ROWS, sceneOf, seatLayout, STAGE_PARTS, touchesBox, type PlacingIn } from "../src/shared/scene.ts";
import { costumeSvg, curtainSvg, emptySeatSvg, fitViewBox, frontRowSvg, judgeSvg, seatHeadSvg, seatRowsSvg, type JudgeId } from "../src/client/halldraw.ts";
import { VIEW_H, VIEW_W } from "../src/client/skeleton.ts";
import { contestantFor } from "../src/shared/contestant.ts";
import { POSES } from "../src/shared/poses.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const JUDGES: JudgeId[] = ["symmetry", "crowd", "old"];

describe("H16: the scene's seats (requirements 23.38)", () => {
  it("for any number of people from 0 to 40, every seat is a finite position inside the scene, nobody sits twice, and nobody sits in the monitor's place", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 40 }), (n) => {
        const seats = seatLayout(n);
        for (const s of seats) {
          expect(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.s)).toBe(true);
          expect(s.x >= 0 && s.x <= 100 && s.y >= 0 && s.y <= 100).toBe(true);
          expect(s.s).toBeGreaterThan(0);
          expect(s.s).toBeLessThanOrEqual(1);
          // the monitor stands over the top right: no head, with its name, touches it, empty seat or taken (23.39)
          expect(touchesBox(MONITOR_BOX, s.x, s.y)).toBe(false);
        }
        const people = seats.filter((s) => s.person !== null).map((s) => s.person as number);
        expect(new Set(people).size).toBe(people.length);
        // as many as are asked for, up to what the room and the server's limit hold
        expect(people.length).toBe(Math.min(n, MAX_SEATED, seats.length));
        for (const p of people) expect(p >= 0 && p < people.length).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("with the monitor in place the room still holds the 24 the server lists", () => {
    expect(seatLayout(MAX_SEATED).filter((s) => s.person !== null)).toHaveLength(MAX_SEATED);
  });

  it("without a monitor the room holds at least the 24 the server lists, and the seats are behind each other: back rows first", () => {
    const seats = seatLayout(MAX_SEATED, null);
    expect(seats.filter((s) => s.person !== null)).toHaveLength(MAX_SEATED);
    for (let i = 1; i < seats.length; i++) expect(seats[i]!.row).toBeGreaterThanOrEqual(seats[i - 1]!.row);
    const rows = SEAT_ROWS.map((r) => r.s);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
  });

  it("any number at all (not a number, negative, huge) gives finite seats and nobody out of range", () => {
    fc.assert(
      fc.property(fc.oneof(fc.double(), fc.integer(), fc.constant(NaN), fc.constant(Infinity)), (n) => {
        const seats = seatLayout(n);
        expect(seats.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y))).toBe(true);
        expect(seats.filter((s) => s.person !== null).length).toBeLessThanOrEqual(MAX_SEATED);
      }),
      { numRuns: runs },
    );
  });

  it("a few people are spread along their rows (names have room), not packed to one side", () => {
    const seats = seatLayout(3, null).filter((s) => s.person !== null);
    expect(seats).toHaveLength(3);
    const xs = seats.map((s) => s.x).sort((a, b) => a - b);
    expect(xs[xs.length - 1]! - xs[0]!).toBeGreaterThan(20);
  });
});

describe("H16: the drawings are whole (requirements 23.38, 23.41, 23.42)", () => {
  it("every judge, from the stage and from the seats, has a head, shoulders, a card with a number to fill, and a text form; the table only from the stage", () => {
    for (const id of JUDGES) {
      for (const view of ["front", "back"] as const) {
        const svg = judgeSvg(id, view, "Judge Name");
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain('class="headg"');
        expect(svg).toContain('class="body"');
        expect(svg).toContain('class="card"');
        expect(svg).toContain('class="cardnum"');
        expect(svg).toMatch(/aria-label="[^"]{12,}"/);
        expect(svg).not.toMatch(/NaN|undefined|Infinity/);
        expect(svg.includes('class="pen"')).toBe(view === "front");
        expect(svg.includes("Judge Name")).toBe(view === "front");
      }
    }
    // each is visibly different
    expect(new Set(JUDGES.map((id) => judgeSvg(id, "front"))).size).toBe(3);
    expect(new Set(JUDGES.map((id) => judgeSvg(id, "back"))).size).toBe(3);
    expect(judgeSvg("symmetry", "front")).toContain("stroke-dasharray");
    expect(judgeSvg("old", "front")).toMatch(/monocle|aria-label="a judge who has seen everything since 1911, with a high collar and a monocle"/);
  });

  it("a name is never put into the drawing unescaped", () => {
    expect(judgeSvg("old", "front", '<b>"x"')).not.toContain("<b>");
    expect(seatHeadSvg('<script>"')).not.toContain("<script>");
  });

  it("the backdrops are plain SVG with finite numbers", () => {
    for (const svg of [curtainSvg(), frontRowSvg(), emptySeatSvg(), seatRowsSvg(SEAT_ROWS.map((r) => r.y + 8))]) {
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe("H19: the whole scene is there with no round (requirements 23.38, 23.41, 23.42)", () => {
  const rounds = fc.oneof(
    fc.constant(null),
    fc.constant({ running: false, phase: "score", poseId: null }),
    fc.record({ running: fc.constant(true), phase: fc.constantFrom("call", "hold", "react", "score"), poseId: fc.constantFrom("front-double-biceps", "most-muscular") }),
  );

  it("both views have all their parts, five entrants and every seat, whatever the round is and however many people are seated", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 40 }), rounds, (audience, round) => {
        const stage = sceneOf("stage", { audience, round });
        const seat = sceneOf("seat", { audience, round });
        expect([...stage.parts]).toEqual([...STAGE_PARTS]);
        expect([...seat.parts]).toEqual([...SEAT_PARTS]);
        expect(stage.entrants).toBe(ENTRANTS);
        expect(seat.entrants).toBe(ENTRANTS);
        expect(stage.seats.length).toBeGreaterThanOrEqual(20);
        expect(stage.seats.filter((s) => s.person !== null)).toHaveLength(Math.min(audience, MAX_SEATED));
        expect(seat.seats).toEqual([]);
      }),
      { numRuns: runs },
    );
  });

  it("with no round the entrants stand at ease and the judges' cards are down; the call and the cards come with the round", () => {
    for (const view of ["stage", "seat"] as const) {
      const none = sceneOf(view, { audience: 3, round: null });
      expect(none.entrantPose).toBeNull();
      expect(none.cardsUp).toBe(false);
      const hold = sceneOf(view, { audience: 3, round: { running: true, phase: "hold", poseId: "most-muscular" } });
      expect(hold.entrantPose).toBe("most-muscular");
      expect(hold.cardsUp).toBe(false);
      expect(sceneOf(view, { audience: 3, round: { running: true, phase: "react", poseId: "most-muscular" } }).cardsUp).toBe(false);
      expect(sceneOf(view, { audience: 3, round: { running: true, phase: "score", poseId: "most-muscular" } }).cardsUp).toBe(true);
      const over = sceneOf(view, { audience: 3, round: { running: false, phase: "score", poseId: null } });
      expect(over.cardsUp).toBe(true);
      expect(over.entrantPose).toBeNull();
    }
  });

  it("the table and the judges are the foreground and the rows fill the middle: the last row's names end above the table's top", () => {
    // the table's container is 36 % of the scene standing on the footlights' 6 %: its top is at 58 %
    const lowest = Math.max(...SEAT_ROWS.map((r) => r.y + 3 + 8));
    expect(lowest).toBeLessThanOrEqual(58);
    // and the rows are not packed into the top: the last row is below the middle of the space above the table
    expect(SEAT_ROWS[SEAT_ROWS.length - 1]!.y).toBeGreaterThanOrEqual(40);
  });
});

describe("H20: each of the five fits its own fifth (requirements 23.41)", () => {
  it("the view box of a fitted figure holds the figure's bounds and stays inside the drawing, for any bounds", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: VIEW_W, noNaN: true }), fc.double({ min: 0, max: VIEW_H, noNaN: true }), fc.double({ min: 0, max: VIEW_W, noNaN: true }), fc.double({ min: 0, max: VIEW_H, noNaN: true }), (a, b, c, d) => {
        const bounds = { x0: Math.min(a, c), x1: Math.max(a, c), y0: Math.min(b, d), y1: Math.max(b, d) };
        const v = fitViewBox(bounds);
        expect(v.x).toBeGreaterThanOrEqual(0);
        expect(v.y).toBeGreaterThanOrEqual(0);
        expect(v.x + v.w).toBeLessThanOrEqual(VIEW_W + 1e-9);
        expect(v.y + v.h).toBeLessThanOrEqual(VIEW_H + 1e-9);
        expect(v.w).toBeGreaterThanOrEqual(60 - 1e-9);
        expect(v.h).toBeGreaterThanOrEqual(100 - 1e-9);
        // everything the figure draws is inside it (a figure that is a thin line is centred in its minimum box)
        if (bounds.x1 - bounds.x0 >= 54) {
          expect(v.x).toBeLessThanOrEqual(bounds.x0 + 1e-9);
          expect(v.x + v.w).toBeGreaterThanOrEqual(bounds.x1 - 1e-9);
        }
        if (bounds.y1 - bounds.y0 >= 94) {
          expect(v.y).toBeLessThanOrEqual(bounds.y0 + 1e-9);
          expect(v.y + v.h).toBeGreaterThanOrEqual(bounds.y1 - 1e-9);
        }
      }),
      { numRuns: runs },
    );
  });

  it("every costume in every pose, and at ease, is drawn fitted with a sane view box, feet at the bottom edge, and the whole figure in it", () => {
    const poses: (string | null)[] = [...POSES.map((p) => p.id), null];
    for (let set = 0; set < 60; set++) {
      const c = contestantFor("fit", set);
      for (const pose of poses) {
        const svg = costumeSvg(c, pose, "x", null, true);
        const m = /viewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)" preserveAspectRatio="xMidYMax meet"/.exec(svg);
        expect(m, `${c.kind} ${pose}`).not.toBeNull();
        const [x, y, w, h] = m!.slice(1).map(Number) as [number, number, number, number];
        expect([x, y, w, h].every(Number.isFinite)).toBe(true);
        expect(x >= 0 && y >= 0 && x + w <= VIEW_W + 0.1 && y + h <= VIEW_H + 0.1, `${c.kind} ${pose}: ${svg.slice(0, 220)}`).toBe(true);
        expect(w).toBeGreaterThanOrEqual(59.9);
        expect(h).toBeGreaterThanOrEqual(99.9);
        // the same figure not fitted keeps the whole drawing
        expect(costumeSvg(c, pose, "x", null, false)).toContain(`viewBox="0 0 ${VIEW_W} ${VIEW_H}"`);
      }
    }
  });

  it("between rounds the costume stands at ease, which is not the first pose", () => {
    const c = contestantFor("fit", 3);
    expect(costumeSvg(c, null, "x", null, false)).not.toBe(costumeSvg(c, POSES[0]!.id, "x", null, false));
  });
});

const entry = (place: number, o: Partial<PlacingIn> = {}): PlacingIn => ({ place, name: `Name ${place}`, house: false, real: 10, staged: 0, total: 10, ...o });
const entries = fc.array(
  fc.record({ house: fc.boolean(), real: fc.integer({ min: 0, max: 400 }), staged: fc.integer({ min: 0, max: 255 }) }),
  { minLength: 5, maxLength: 5 },
);

describe("H17: the placing's rows (requirements 23.44)", () => {
  it("each row shows its number once and a house entrant is marked house once, a person never", () => {
    fc.assert(
      fc.property(entries, fc.option(fc.integer({ min: 0, max: 4 }), { nil: null }), (es, you) => {
        const input = es.map((e, i) => entry(i, { ...e, total: e.real + e.staged }));
        const rows = placingRows(input, you);
        const html = placingHtml(rows);
        const items = html.split("<li").slice(1);
        expect(items).toHaveLength(5);
        items.forEach((li, i) => {
          expect(li.match(/class="rank"/g)).toHaveLength(1);
          expect(li).toContain(`<span class="rank">${i + 1}</span>`);
          expect(li.match(/class="hm"/g)?.length ?? 0).toBe(rows[i]!.house ? 1 : 0);
          // the word "house" appears once in a house row (in its mark), and a house row has no staged part of its own
          expect((li.match(/house/g) ?? []).length).toBe(rows[i]!.house ? 1 : 0);
          if (rows[i]!.house) expect(li).not.toContain("staged");
        });
        // no list numbering of its own besides the rank (a plain <ol> would number twice)
        expect(html.startsWith("<ol>")).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("the viewer's row is bold and says you, once, and only a person can be you", () => {
    const rows = placingRows([entry(0, { name: "Ann" }), entry(1, { house: true, name: "Mummy" }), entry(2)], 0);
    const html = placingHtml(rows);
    expect(html.match(/class="you"/g)).toHaveLength(1);
    expect(html.match(/class="yu"/g)).toHaveLength(1);
    const asHouse = placingRows([entry(1, { house: true })], 1);
    expect(placingHtml(asHouse)).not.toContain('class="yu"');
  });

  it("names are escaped", () => {
    const html = placingHtml(placingRows([entry(0, { name: '<img src=x onerror="1">' })], null));
    expect(html).not.toContain("<img");
  });

  it("the big line speaks for the athlete, or for the favourite of a seat, and for nobody else", () => {
    const rows = placingRows([entry(2, { name: "A" }), entry(0, { name: "B", house: true }), entry(1, { name: "C" })], 1);
    expect(placeLine(rows, null)).toBe("You placed 3rd");
    const seat = placingRows([entry(2), entry(0), entry(1)], null);
    expect(placeLine(seat, 0)).toBe("Number 1 placed 2nd");
    expect(placeLine(seat, null)).toBe("");
    expect(placeLine(seat, 4)).toBe("");
  });

  it("the ordinals are right", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
  });
});
