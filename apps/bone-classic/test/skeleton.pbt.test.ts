import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSkeleton, renderSkeleton, STANCES, VIEW_H, VIEW_W, type SkeletonModel } from "../src/client/skeleton.ts";
import type { Gaze, Mood } from "../src/shared/haunt.ts";
import { POSES } from "../src/shared/poses.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const moods: Mood[] = ["pose", "proud", "shrug", "point", "back"];
const gazes: Gaze[] = ["pose", "viewer", "away"];

function coordinates(m: SkeletonModel): { xs: number[]; ys: number[] } {
  const xs = [...m.lines.flatMap((l) => [l.x1, l.x2]), ...m.circles.map((c) => c.cx), ...m.ellipses.map((e) => e.cx), m.head.x, m.jaw.hx, m.plaque.x];
  const ys = [...m.lines.flatMap((l) => [l.y1, l.y2]), ...m.circles.map((c) => c.cy), ...m.ellipses.map((e) => e.cy), m.head.y, m.jaw.hy, m.plaque.y];
  for (const s of m.paths)
    for (const seg of s.segs)
      for (let i = 1; i < seg.length; i++) (i % 2 === 1 ? xs : ys).push(seg[i] as number);
  return { xs, ys };
}

describe("P18 and P30: the drawing", () => {
  it("has a stance for every pose of the clock", () => {
    for (const p of POSES) expect(STANCES[p.id], p.id).toBeDefined();
  });

  it("keeps every coordinate finite and inside the view box, for every pose, mood, gaze and any pride", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...POSES.map((p) => p.id), "not-a-pose"),
        fc.oneof(fc.double({ min: -2, max: 3 }), fc.constant(Number.NaN), fc.constant(Infinity)),
        fc.constantFrom(...moods),
        fc.constantFrom(...gazes),
        fc.constantFrom(undefined, "point", "listen", "count"),
        fc.oneof(fc.integer({ min: -2, max: 6 }), fc.constant(Number.NaN), fc.constant(undefined)),
        fc.oneof(fc.double({ min: -1, max: 2, noNaN: true }), fc.constant(undefined)),
        (id, pride, mood, gaze, gesture, fingers, look) => {
          const m = buildSkeleton(id, pride, { mood, gaze, gesture, fingers, look });
          const { xs, ys } = coordinates(m);
          for (const x of xs) expect(Number.isFinite(x) && x >= 0 && x <= VIEW_W).toBe(true);
          for (const y of ys) expect(Number.isFinite(y) && y >= 0 && y <= VIEW_H).toBe(true);
          expect(m.ellipses.filter((e) => e.part === "spine").length).toBeGreaterThan(8);
        },
      ),
      { numRuns: runs },
    );
  });

  it("has every rib bar 0..9 (twice) and the collar bar 10 in every view", () => {
    for (const id of POSES.map((p) => p.id)) {
      for (const mood of moods) {
        const m = buildSkeleton(id, 0.5, { mood });
        for (let bar = 0; bar <= 10; bar++) expect(m.paths.filter((s) => s.bar === bar).length, `${id} ${mood} bar ${bar}`).toBeGreaterThanOrEqual(2);
        expect(m.paths.filter((s) => s.bar !== undefined && s.bar > 10)).toEqual([]);
      }
    }
  });

  it("puffs the ribcage and tilts the skull as the belt score rises, a little more at each step", () => {
    const reach = (pride: number): number => {
      const m = buildSkeleton("front-double-biceps", pride);
      return Math.max(...m.paths.filter((s) => s.part === "ribs" && s.bar !== undefined).flatMap((s) => s.segs.filter((g) => g[0] === "Q").map((g) => Math.abs((g[3] as number) - 120))));
    };
    const rot = (pride: number): number => buildSkeleton("front-double-biceps", pride).ellipses.find((e) => e.part === "skull")!.rot;
    expect(reach(1)).toBeGreaterThan(reach(0));
    expect(rot(0)).toBe(0);
    expect(rot(1)).toBeLessThan(0);
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(reach(hi)).toBeGreaterThanOrEqual(reach(lo) - 0.11);
        expect(rot(hi)).toBeLessThanOrEqual(rot(lo) + 0.11);
      }),
      { numRuns: runs },
    );
  });

  it("counts on finger bones: more fingers up, more bones drawn; the sockets shift when it looks down", () => {
    const n = (f: number) => buildSkeleton("front-double-biceps", 0, { gesture: "count", fingers: f }).lines.length;
    for (let f = 0; f < 4; f++) expect(n(f + 1)).toBeGreaterThan(n(f));
    const socketY = (look: number) => buildSkeleton("front-double-biceps", 0, { look }).circles.find((c) => c.part === "skull" && c.fill === "dark")!.cy;
    expect(socketY(1)).toBeGreaterThan(socketY(0));
  });

  it("turns the skull to the viewer or away, and the whole body to its back", () => {
    expect(buildSkeleton("side-chest", 0, { gaze: "viewer" }).headView).toBe("front");
    expect(buildSkeleton("front-double-biceps", 0, { gaze: "away" }).headView).toBe("back");
    expect(buildSkeleton("front-double-biceps", 0, { mood: "back" }).headView).toBe("back");
    expect(buildSkeleton("side-chest", 0).headView).toBe("side");
  });

  it("renders SVG text made from numbers only, with groups, glows and a label", () => {
    const svg = renderSkeleton(buildSkeleton("side-chest", 0.5), 'a "label" <b>');
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).not.toMatch(/NaN|undefined|<b>/);
    expect(svg).toContain('aria-label="a label b"');
    for (const g of ["fig", "torso", "arms", "legs", "head", "jaw", "belt"]) expect(svg).toContain(`data-g="${g}"`);
    expect((svg.match(/class="glow"/g) ?? []).length).toBe(22);
    expect(svg).toContain("data-engrave");
  });
});
