import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSkeleton, renderSkeleton, STANCES, VIEW_H, VIEW_W, type Gesture, type SkeletonModel } from "../src/client/skeleton.ts";
import type { Mood } from "../src/shared/haunt.ts";
import { POSES } from "../src/shared/poses.ts";
import { PROP_IDS, QUIRK_IDS } from "../src/shared/quirks.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const moods: Mood[] = ["pose", "proud", "shrug", "point", "back"];
const gestures: (Gesture | undefined)[] = [undefined, "point", "listen", "count"];
const cards = ["pinned", "held"] as const;
const castOf = (quirks: readonly string[], card: "pinned" | "held" = "pinned", prop: string | null = null) => ({ quirks, number: 13, card, prop });

type Shape = { q?: string };
const shapes = (m: SkeletonModel): Shape[] => [...m.lines, ...m.circles, ...m.ellipses, ...m.paths, ...m.texts];
const taggedBy = (m: SkeletonModel, q: string): number => shapes(m).filter((s) => s.q === q).length;

function everyPoint(m: SkeletonModel): { xs: number[]; ys: number[] } {
  const xs = [...m.lines.flatMap((l) => [l.x1, l.x2]), ...m.circles.map((c) => c.cx), ...m.ellipses.map((e) => e.cx), ...m.texts.map((t) => t.x), m.head.x];
  const ys = [...m.lines.flatMap((l) => [l.y1, l.y2]), ...m.circles.map((c) => c.cy), ...m.ellipses.map((e) => e.cy), ...m.texts.map((t) => t.y), m.head.y];
  for (const s of m.paths) for (const seg of s.segs) for (let i = 1; i < seg.length; i++) (i % 2 === 1 ? xs : ys).push(seg[i] as number);
  return { xs, ys };
}

/** The x of every shape of the body (not the skull or jaw, not a quirk, prop, act or card). */
function bodyXs(m: SkeletonModel): number[] {
  const xs: number[] = [];
  const body = (part: string): boolean => part !== "skull" && part !== "jaw";
  for (const l of m.lines) if (body(l.part) && l.q === undefined) xs.push(l.x1, l.x2);
  for (const c of m.circles) if (body(c.part) && c.q === undefined) xs.push(c.cx);
  for (const e of m.ellipses) if (body(e.part) && e.q === undefined) xs.push(e.cx);
  for (const s of m.paths) if (body(s.part) && s.q === undefined) for (const seg of s.segs) for (let i = 1; i < seg.length; i += 2) xs.push(seg[i] as number);
  return xs;
}

describe("P40: every quirk is drawn, in every pose, mood and gesture", () => {
  it("has shapes tagged with each quirk, for every pose and every mood", () => {
    for (const id of QUIRK_IDS) {
      for (const pose of POSES) {
        for (const mood of moods) {
          const m = buildSkeleton(pose.id, 0.4, { mood, cast: castOf([id]) });
          expect(taggedBy(m, id), `${id} in ${pose.id} ${mood}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("has shapes tagged with each quirk in every gesture, every gaze and for any pride", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...QUIRK_IDS),
        fc.constantFrom(...POSES.map((p) => p.id)),
        fc.constantFrom(...gestures),
        fc.constantFrom("pose", "viewer", "away" as const),
        fc.oneof(fc.double({ min: -1, max: 2, noNaN: true }), fc.constant(Number.NaN)),
        (id, pose, gesture, gaze, pride) => {
          const m = buildSkeleton(pose, pride, { ...(gesture ? { gesture } : {}), gaze, cast: castOf([id]) });
          expect(taggedBy(m, id)).toBeGreaterThan(0);
        },
      ),
      { numRuns: runs },
    );
  });

  it("keeps everything inside the view box, with every quirk, every prop and either card at once", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...POSES.map((p) => p.id), "not-a-pose"),
        fc.constantFrom(...moods),
        fc.constantFrom(...gestures),
        fc.constantFrom(...PROP_IDS, null),
        fc.constantFrom(...cards),
        fc.oneof(fc.double({ min: 0, max: 1, noNaN: true }), fc.constant(Number.NaN)),
        (pose, mood, gesture, prop, card, pride) => {
          const m = buildSkeleton(pose, pride, { mood, ...(gesture ? { gesture } : {}), cast: castOf(QUIRK_IDS, card, prop) });
          const { xs, ys } = everyPoint(m);
          for (const x of xs) expect(Number.isFinite(x) && x >= 0 && x <= VIEW_W).toBe(true);
          for (const y of ys) expect(Number.isFinite(y) && y >= 0 && y <= VIEW_H).toBe(true);
        },
      ),
      { numRuns: runs },
    );
  });

  it("ignores a quirk it does not know, draws a prop under its own name, and renders no NaN or undefined", () => {
    const m = buildSkeleton("side-chest", 0.2, { cast: castOf(["no-such-quirk", "spoon"], "held", "shaker") });
    expect(taggedBy(m, "no-such-quirk")).toBe(0);
    expect(taggedBy(m, "spoon")).toBeGreaterThan(0);
    expect(taggedBy(m, "prop:shaker")).toBeGreaterThan(0);
    const svg = renderSkeleton(buildSkeleton("front-double-biceps", 0.2, { cast: castOf(QUIRK_IDS, "pinned", "oil") }), "label");
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    expect(svg).toContain('data-q="card"');
    expect((svg.match(/class="glow"/g) ?? []).length).toBe(22);
  });

  it("moves props and the gold tooth by the plate: they carry a motion mark, and the popped rib exists only in Most muscular", () => {
    const svg = renderSkeleton(buildSkeleton("front-double-biceps", 0, { cast: castOf(["gold-tooth"], "pinned", "shaker") }), "x");
    expect(svg).toContain('data-fx="glint"');
    expect(svg).toContain('data-fx="drop:0"');
    expect(renderSkeleton(buildSkeleton("most-muscular", 0, { cast: castOf([], "pinned", null) }), "x")).toContain('data-fx="pop"');
    expect(renderSkeleton(buildSkeleton("front-double-biceps", 0, { cast: castOf([], "pinned", null) }), "x")).not.toContain('data-fx="pop"');
    expect(renderSkeleton(buildSkeleton("front-double-biceps", 0, { cast: castOf([], "pinned", "towel") }), "x")).toContain('data-fx="sway"');
  });

  it("shows the acts of the three poses", () => {
    for (const pose of ["abs-and-thighs", "front-double-biceps"]) expect(taggedBy(buildSkeleton(pose, 0, { cast: castOf([]) }), "act"), pose).toBeGreaterThan(0);
    expect(taggedBy(buildSkeleton("side-chest", 0, { cast: castOf([]) }), "act")).toBe(0);
  });
});

describe("P41: side poses and the number card", () => {
  const sidePoses = Object.entries(STANCES).filter(([, s]) => s.view === "side").map(([id]) => id);

  it("draws the body as nearly one line when side-on, with the skull kept and the card, label and quirks kept", () => {
    expect(sidePoses.sort()).toEqual(["side-chest", "side-triceps"]);
    for (const pose of sidePoses) {
      for (const card of cards) {
        const m = buildSkeleton(pose, 0.3, { cast: castOf(QUIRK_IDS.slice(0, 4), card) });
        expect(m.side).toBe(true);
        for (const x of bodyXs(m)) expect(Math.abs(x - 120), `${pose} ${card}`).toBeLessThanOrEqual(12);
        expect(m.ellipses.find((e) => e.part === "skull")!.rx).toBeGreaterThanOrEqual(16);
        expect(m.paths.filter((s) => s.q === "card").length).toBeGreaterThan(0);
        expect(taggedBy(m, "taped-skull") + taggedBy(m, "gold-tooth") + taggedBy(m, "tiny-wig") + taggedBy(m, "monocle")).toBeGreaterThan(0);
      }
    }
    // front poses are not flattened
    const front = buildSkeleton("front-lat-spread", 0, {});
    expect(front.side).toBe(false);
    expect(Math.max(...bodyXs(front).map((x) => Math.abs(x - 120)))).toBeGreaterThan(30);
  });

  it("draws the number card in every pose, mood and gesture, with digits only, inside the view box", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...POSES.map((p) => p.id)),
        fc.constantFrom(...moods),
        fc.constantFrom(...gestures),
        fc.constantFrom(...cards),
        fc.integer({ min: 1, max: 99 }),
        (pose, mood, gesture, card, number) => {
          const m = buildSkeleton(pose, 0.5, { mood, ...(gesture ? { gesture } : {}), cast: { quirks: [], number, card, prop: null } });
          const texts = m.texts.filter((t) => t.q === "card");
          expect(texts).toHaveLength(1);
          expect(texts[0]!.text).toBe(String(number));
          expect(texts[0]!.x >= 0 && texts[0]!.x <= VIEW_W && texts[0]!.y >= 0 && texts[0]!.y <= VIEW_H).toBe(true);
          expect(m.paths.some((s) => s.q === "card")).toBe(true);
        },
      ),
      { numRuns: runs },
    );
  });

  it("puts only digits and our own fixed words in the SVG text", () => {
    const svg = renderSkeleton(buildSkeleton("side-triceps", 0, { cast: castOf(QUIRK_IDS) }), "x");
    const words = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
    for (const w of words) expect(w).toMatch(/^[A-Za-z0-9 '.\-]*$/);
  });
});

/** The box round the shapes tagged `q`, from the points that were generated (line ends, circle and ellipse extents, path points). */
function boxOf(m: SkeletonModel, q: string): { w: number; h: number; minX: number; maxX: number; minY: number; maxY: number } | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const l of m.lines) if (l.q === q) xs.push(l.x1, l.x2), ys.push(l.y1, l.y2);
  for (const c of m.circles) if (c.q === q) xs.push(c.cx - c.r, c.cx + c.r), ys.push(c.cy - c.r, c.cy + c.r);
  for (const e of m.ellipses) if (e.q === q) xs.push(e.cx - e.rx, e.cx + e.rx), ys.push(e.cy - e.ry, e.cy + e.ry);
  for (const s of m.paths) if (s.q === q) for (const g of s.segs) if (g[0] !== "Z") xs.push(g[g.length - 2] as number), ys.push(g[g.length - 1] as number);
  if (xs.length === 0) return null;
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { w: maxX - minX, h: maxY - minY, minX, maxX, minY, maxY };
}

/** Requirements 19.30: at least 34 units across (about 9% of the plate's width on a 390 px phone), 42 for the four that cover a body part. */
const MIN_SIZE: Record<string, number> = { "tiny-wig": 42, "baggy-trunks": 42, "dog-femur": 42, "peg-leg": 42 };
const minSize = (id: string): number => MIN_SIZE[id] ?? 34;

describe("P50: the quirks are seen", () => {
  it("draws every quirk big enough, inside the plate, in every pose, mood and gesture", () => {
    for (const id of QUIRK_IDS) {
      for (const pose of POSES) {
        for (const mood of moods) {
          for (const gesture of mood === "pose" ? gestures : [undefined]) {
            const m = buildSkeleton(pose.id, 0.4, { mood, ...(gesture ? { gesture } : {}), cast: castOf([id]) });
            const b = boxOf(m, id);
            const at = `${id} in ${pose.id} ${mood} ${gesture ?? "-"}`;
            expect(b, at).not.toBeNull();
            expect(Math.max(b!.w, b!.h), `${at}: ${JSON.stringify(b)}`).toBeGreaterThanOrEqual(minSize(id));
            expect(b!.minX >= 0 && b!.maxX <= VIEW_W && b!.minY >= 0 && b!.maxY <= VIEW_H, at).toBe(true);
          }
        }
      }
    }
  });

  it("draws quirks in bright strokes: no quirk uses the faint tint as its only stroke, and no text but the card's digits is drawn", () => {
    for (const id of QUIRK_IDS) {
      const m = buildSkeleton("front-double-biceps", 0, { cast: castOf([id]) });
      const mine = [...m.lines, ...m.circles, ...m.ellipses, ...m.paths].filter((s) => s.q === id) as { tone?: string; fill?: string }[];
      expect(mine.some((s) => s.tone === "hot" || s.tone === "gold" || s.fill === "hot" || s.fill === "gold"), id).toBe(true);
      expect(m.texts.every((t) => t.q === "card" && /^\d{1,2}$/.test(t.text)), id).toBe(true);
    }
  });

  it("makes metal gold, with a star that glints, and nothing else gold", () => {
    for (const id of ["gold-tooth", "medal", "pacemaker"]) {
      const m = buildSkeleton("front-lat-spread", 0, { cast: castOf([id]) });
      expect(m.lines.filter((l) => l.q === id && l.fx === "glint" && l.tone === "gold").length, id).toBeGreaterThanOrEqual(4);
      expect([...m.paths, ...m.circles].some((s) => s.q === id && (s.fill === "gold" || s.tone === "gold")), id).toBe(true);
    }
    for (const id of QUIRK_IDS.filter((q) => !["gold-tooth", "medal", "pacemaker"].includes(q))) {
      const m = buildSkeleton("front-lat-spread", 0, { cast: castOf([id]) });
      expect(shapes(m).filter((s) => s.q === id && (s as { tone?: string }).tone === "gold"), id).toHaveLength(0);
    }
  });

  it("puts the quirks on the skeleton's own anchors, so a different pose moves them", () => {
    for (const id of ["baggy-trunks", "bow-tie", "tiny-wig", "dog-femur", "peg-leg"]) {
      const a = boxOf(buildSkeleton("front-double-biceps", 0, { cast: castOf([id]) }), id)!;
      const b = boxOf(buildSkeleton("abs-and-thighs", 0, { cast: castOf([id]) }), id)!;
      const c = boxOf(buildSkeleton("front-double-biceps", 0, { cast: castOf([id]) }), id)!;
      expect(c).toEqual(a);
      expect(b).toBeDefined();
    }
    // the legs differ between these poses, so the things on the legs differ with them
    const legs = (pose: string, id: string) => boxOf(buildSkeleton(pose, 0, { cast: castOf([id]) }), id)!;
    expect(legs("abs-and-thighs", "peg-leg")).not.toEqual(legs("front-double-biceps", "peg-leg"));
    expect(legs("abs-and-thighs", "dog-femur")).not.toEqual(legs("front-double-biceps", "dog-femur"));
  });

  it("lets the sockets glance toward a quirk", () => {
    const sockets = (peek?: { x: number; y: number }) => buildSkeleton("front-double-biceps", 0, { ...(peek ? { peek } : {}) }).circles.filter((c) => c.part === "skull" && c.fill === "dark").map((c) => [c.cx, c.cy]);
    expect(sockets({ x: 1, y: 0 })[0]![0]).toBeGreaterThan(sockets()[0]![0]!);
    expect(sockets({ x: -1, y: 0 })[0]![0]).toBeLessThan(sockets()[0]![0]!);
    expect(sockets({ x: 0, y: 1 })[0]![1]).toBeGreaterThan(sockets()[0]![1]!);
    expect(sockets({ x: 0, y: 0 })).toEqual(sockets());
  });
});

describe("P52: the number card is big", () => {
  it("is at least 36 by 24 units with digits of at least 16, in every pose, mood and gesture, pinned or held", () => {
    fc.assert(
      fc.property(fc.constantFrom(...POSES.map((p) => p.id)), fc.constantFrom(...moods), fc.constantFrom(...gestures), fc.constantFrom(...cards), (pose, mood, gesture, card) => {
        const m = buildSkeleton(pose, 0.3, { mood, ...(gesture ? { gesture } : {}), cast: castOf([], card) });
        const b = boxOf(m, "card")!;
        expect(b.w).toBeGreaterThanOrEqual(36);
        expect(b.h).toBeGreaterThanOrEqual(24);
        const digits = m.texts.find((t) => t.q === "card")!;
        expect(digits.size).toBeGreaterThanOrEqual(16);
      }),
      { numRuns: runs },
    );
  });
});
