import fc from "fast-check";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BODY_PAD, bodySvg, HEAD_R } from "../src/client/costumebody.ts";
import { costumeSvg, figureBounds } from "../src/client/halldraw.ts";
import { buildSkeleton, renderSkeleton, STANCES, VIEW_W } from "../src/client/skeleton.ts";
import { contestantFor } from "../src/shared/contestant.ts";
import { KINDS } from "../src/shared/kinds.ts";
import { POSES } from "../src/shared/poses.ts";

// The chunky costumes and the party polish (requirements 24.17, design H27 to H29).
const runs = Number(process.env.PBT_RUNS ?? 100);
const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, "..", "hall.html"), "utf8");
const cast = (kind: string, variant: number) => ({ quirks: [] as string[], number: 7, card: "pinned" as const, prop: null, kind, variant });
const stanceIds = Object.keys(STANCES);

describe("H27: every costume has a chunky body on the athlete's joints", () => {
  it("for any kind, variant and pose the body is finite, drawn first, with a big head and only palette tokens", () => {
    fc.assert(
      fc.property(fc.constantFrom(...KINDS), fc.integer({ min: 0, max: 999 }), fc.constantFrom(...stanceIds), fc.double({ min: 0, max: 1, noNaN: true }), (kind, variant, pose, pride) => {
        const model = buildSkeleton(pose, pride, { cast: cast(kind, variant) });
        expect(model.body).toBeDefined();
        const body = bodySvg(model.body!);
        expect(body.startsWith('<g data-g="body">')).toBe(true);
        expect(body).not.toMatch(/NaN|undefined|Infinity/);
        expect(body).not.toMatch(/#[0-9a-f]{3,8}\b/i);
        for (const m of body.matchAll(/var\(--([a-z0-9-]+)\)/g)) expect(["outline", "fig-fill", "fig-alt", "fig-face", "fig-line", "fig-hot", "fig-gold", "white"]).toContain(m[1]);
        const svg = renderSkeleton(model, "x");
        expect(svg.indexOf('data-g="body"')).toBeGreaterThan(0);
        expect(svg.indexOf('data-g="body"')).toBeLessThan(svg.indexOf('data-g="legs"'));
        expect(svg).not.toMatch(/NaN|undefined|Infinity/);
      }),
      { numRuns: runs },
    );
  });

  it("the head is about a quarter of the figure's height, in the body's own units", () => {
    for (const kind of KINDS) {
      for (const pose of stanceIds.filter((id) => STANCES[id]!.view === "front")) {
        const model = buildSkeleton(pose, 0.4, { cast: cast(kind, 3) });
        const b = figureBounds(model);
        const share = (2 * HEAD_R) / (b.y1 - b.y0);
        expect(share, `${kind} ${pose}`).toBeGreaterThan(0.18);
        expect(share, `${kind} ${pose}`).toBeLessThan(0.32);
        // the figure's bounds hold every joint with the width of a limb
        for (const l of [...model.body!.arms, ...model.body!.legs]) for (const p of [l.a, l.b, l.c]) {
          expect(Math.max(0, p.x - BODY_PAD)).toBeGreaterThanOrEqual(b.x0 - 1e-9);
          expect(Math.min(VIEW_W, p.x + BODY_PAD)).toBeLessThanOrEqual(b.x1 + 1e-9);
        }
      }
    }
  });

  it("the four costumes are told apart by their colours: each kind has its own class and its own fill", () => {
    const fills = new Set<string>();
    for (const kind of KINDS) {
      expect(html, kind).toMatch(new RegExp(`\\.k-${kind}\\{[^}]*--fig-fill:#[0-9a-f]{6}`, "i"));
      fills.add(new RegExp(`\\.k-${kind}\\{[^}]*--fig-fill:(#[0-9a-f]{6})`, "i").exec(html)![1]!.toLowerCase());
    }
    expect(fills.size).toBe(KINDS.length);
  });

  it("every costume in every pose is drawn with its kind's class and a body as wide as the body, inside the drawing", () => {
    const poses: (string | null)[] = [...POSES.map((p) => p.id), null];
    for (let set = 0; set < 30; set++) {
      const c = contestantFor("body", set);
      for (const pose of poses) {
        const svg = costumeSvg(c, pose, "x", null, true);
        expect(svg).toContain(`class="fig k-${c.kind}"`);
        const m = /viewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg)!;
        const [x, , w] = m.slice(1).map(Number) as [number, number, number];
        expect(w).toBeCloseTo(108, 0);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(VIEW_W + 0.1);
      }
    }
  });
});

describe("H28: the five are never faint, and the favourite is shown without dimming the others", () => {
  it("no rule dims an entrant, and the favourite has a star", () => {
    expect(html).not.toMatch(/has-fav[^{]*\{[^}]*opacity/);
    for (const m of html.matchAll(/\.entrant[^{]*\{([^}]*)\}/g)) {
      // (the spotlight cone is a pseudo-element: it is not the entrant)
      if (m[0].split("{")[0]!.includes("::")) continue;
      for (const o of m[1]!.matchAll(/(?:^|;)opacity:([0-9.]+)/g)) expect(Number(o[1]), m[0]).toBeGreaterThanOrEqual(0.85);
    }
    expect(html).toMatch(/\.entrant\[aria-pressed=true\] \.fav\{display:block\}/);
  });
});

describe("H29: names are not cut short, and the header is one line", () => {
  it("a seated person's flag shows at least eight characters, and the entrant's name may take two lines", () => {
    const flag = /\.head span\{[^}]*max-width:(\d+)ch/.exec(html);
    expect(flag).not.toBeNull();
    expect(Number(flag![1])).toBeGreaterThanOrEqual(8);
    expect(html).toMatch(/\.head span\{[^}]*width:max-content/);
    expect(html).toMatch(/\.entrant \.who\{[^}]*-webkit-line-clamp:2/);
    expect(html).not.toMatch(/\.entrant \.who\{[^}]*white-space:nowrap/);
  });

  it("the placing's tags are never cut: they do not shrink, and the name wraps", () => {
    expect(html).toMatch(/#placing \.nm\{[^}]*display:flex;[^}]*flex-wrap:wrap/);
    expect(html).toMatch(/#placing \.nm i,#placing \.nm b\{[^}]*flex:0 0 auto;[^}]*white-space:nowrap/);
    expect(html).not.toMatch(/#placing \.nm\{[^}]*text-overflow/);
  });

  it("the title stays on one line and the header may wrap the button, never the title", () => {
    expect(html).toMatch(/h1\{[^}]*white-space:nowrap/);
    expect(html).toMatch(/#headRow\{[^}]*flex-wrap:wrap/);
  });
});
