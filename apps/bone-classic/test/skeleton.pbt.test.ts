import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSkeleton, renderSkeleton, STANCES, VIEW_H, VIEW_W } from "../src/client/skeleton.ts";
import { POSES } from "../src/shared/poses.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

describe("P18: the drawing", () => {
  it("has a stance for every pose of the clock", () => {
    for (const p of POSES) expect(STANCES[p.id], p.id).toBeDefined();
  });

  it("keeps every coordinate finite and inside the view box, for every pose and any pride", () => {
    fc.assert(
      fc.property(fc.constantFrom(...POSES.map((p) => p.id), "not-a-pose"), fc.oneof(fc.double({ min: -2, max: 3 }), fc.constant(Number.NaN), fc.constant(Infinity)), (id, pride) => {
        const m = buildSkeleton(id, pride);
        const xs = [...m.lines.flatMap((l) => [l.x1, l.x2]), ...m.circles.map((c) => c.cx), ...m.ellipses.map((e) => e.cx)];
        const ys = [...m.lines.flatMap((l) => [l.y1, l.y2]), ...m.circles.map((c) => c.cy), ...m.ellipses.map((e) => e.cy)];
        for (const x of xs) expect(Number.isFinite(x) && x >= 0 && x <= VIEW_W).toBe(true);
        for (const y of ys) expect(Number.isFinite(y) && y >= 0 && y <= VIEW_H).toBe(true);
        expect(m.circles.filter((c) => c.solid).length).toBeGreaterThan(5); // vertebrae and empty sockets
      }),
      { numRuns: runs },
    );
  });

  it("puffs the ribcage and tilts the skull as the belt score rises", () => {
    const low = buildSkeleton("front-double-biceps", 0);
    const high = buildSkeleton("front-double-biceps", 1);
    const width = (m: typeof low) => Math.max(...m.lines.filter((l) => l.w === 2.2).map((l) => Math.abs(l.x2 - 120)));
    expect(width(high)).toBeGreaterThan(width(low));
    expect(Math.abs(low.ellipses[0]!.rot)).toBe(0);
    expect(high.ellipses[0]!.rot).toBeLessThan(0);
  });

  it("renders SVG text made from numbers only, with empty sockets and a label", () => {
    const svg = renderSkeleton(buildSkeleton("side-chest", 0.5), 'a "label" <b>');
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).not.toMatch(/NaN|undefined|<b>/);
    expect(svg).toContain('aria-label="a label b"');
  });
});
