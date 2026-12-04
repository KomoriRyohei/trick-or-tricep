import fc from "fast-check";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { confettiPieces, contrast, GOOD_CHEER, isGoodCheer, MAX_PIECES, SWEET_COLOURS, SWEETS, sweetSvg } from "../src/shared/party.ts";

// The party look (requirements 24; design H21 to H24). The palette is read from hall.html's `:root`: the one place the colours are written.
const runs = Number(process.env.PBT_RUNS ?? 200);
const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(join(here, "..", rel), "utf8");
const html = read("hall.html");
const rootBlock = /:root\{([\s\S]*?)--jh:/.exec(html)?.[1] ?? "";
const tokens: Record<string, string> = Object.fromEntries([...rootBlock.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1]!, m[2]!]));

const REQUIRED = ["ground", "ground-2", "panel", "ink", "outline", "white", "mute", "mute-ground", "accent1", "accent2", "accent3", "danger", "danger-ground", "fig-bone", "fig-body", "fig-hot", "fig-gold", "fig-tint", "fig-mute", "fig-fill", "fig-alt", "fig-face", "fig-line"];

/** [text, background, minimum ratio, where it is used]. Large display type needs 3, everything else 4.5. */
const PAIRS: [string, string, number, string][] = [
  ["ink", "panel", 4.5, "text on a sticker card, the placing, fields"],
  ["ink", "white", 4.5, "the fields, the speech bubble, the judges' cards"],
  ["ink", "accent1", 4.5, "the title, tags, the primary button"],
  ["ink", "accent2", 4.5, "the call, name signs, picked costume, your row"],
  ["ink", "accent3", 4.5, "number stickers, the cheer button, 'you'"],
  ["white", "ground", 4.5, "text on the page"],
  ["white", "ground-2", 4.5, "text on the plate"],
  ["white", "outline", 4.5, "the monitor's label"],
  ["accent2", "outline", 4.5, "the neon sign"],
  ["mute", "panel", 4.5, "quiet text on a sticker card"],
  ["mute-ground", "ground", 4.5, "quiet text on the page (the status line)"],
  ["danger", "panel", 4.5, "refusals, taken, stale, (not shown)"],
  ["danger-ground", "ground", 4.5, "the same on the page"],
  ["white", "danger", 4.5, "white text on the danger tone"],
  ["white", "accent3", 3, "large display type on pink"],
  ["accent2", "ground", 3, "large display type in lime"],
];

describe("the palette (H21)", () => {
  it("has every token as a six-digit hex in hall.html's :root", () => {
    for (const name of REQUIRED) expect(tokens[name], name).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("meets the contrast of every text and background pair the page uses", () => {
    for (const [fg, bg, min, where] of PAIRS) {
      const ratio = contrast(tokens[fg]!, tokens[bg]!);
      expect(ratio, `${fg} on ${bg} (${where}) is ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
    }
  });

  it("measures contrast the way WCAG does: symmetric, at least 1, 21 for black on white", () => {
    const hex = fc.integer({ min: 0, max: 0xffffff }).map((n) => `#${n.toString(16).padStart(6, "0")}`);
    fc.assert(
      fc.property(hex, hex, (a, b) => {
        expect(contrast(a, b)).toBeCloseTo(contrast(b, a), 10);
        expect(contrast(a, b)).toBeGreaterThanOrEqual(1);
        expect(contrast(a, b)).toBeLessThanOrEqual(21 + 1e-9);
        expect(contrast(a, a)).toBeCloseTo(1, 10);
      }),
      { numRuns: runs },
    );
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 10);
  });
});

describe("nothing from outside (H22)", () => {
  it("the page names no other origin: no http(s) URL once the XML namespace of the inline icon is set aside", () => {
    const withoutNamespaces = html.replace(/xmlns=(?:'[^']*'|"[^"]*")/g, "");
    expect(withoutNamespaces).not.toMatch(/https?:\/\//i);
    expect(withoutNamespaces).not.toMatch(/@import|\/\/[a-z0-9.-]+\.[a-z]{2,}\//i);
  });

  it("every url() in the page's CSS is this origin's /fonts/, the font is swapped in and preloaded", () => {
    const urls = [...html.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]!.replace(/["']/g, ""));
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u.startsWith("/fonts/"), u).toBe(true);
    expect(html).toMatch(/@font-face\{[^}]*font-display:swap/);
    expect(html).toMatch(/<link rel="preload" href="\/fonts\/fredoka-600-latin\.woff2" as="font" type="font\/woff2" crossorigin>/);
  });

  it("the drawings write no colour of their own: only var(--token)", () => {
    for (const file of ["src/client/halldraw.ts", "src/client/skeleton.ts", "src/client/costumebody.ts", "src/client/hallround.ts", "src/client/hall.ts", "src/shared/party.ts"]) {
      const text = read(file);
      expect(text, file).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(text, file).not.toMatch(/\b(?:rgba?|hsla?)\(/i);
    }
  });

  it("every drawing token the TypeScript names is defined in hall.html", () => {
    const defined = new Set([...html.matchAll(/--([a-z0-9-]+):/gi)].map((m) => m[1]!));
    for (const file of ["src/client/halldraw.ts", "src/client/skeleton.ts", "src/client/costumebody.ts", "src/shared/party.ts"]) {
      for (const m of read(file).matchAll(/var\(--([a-z0-9-]+)\)/gi)) expect(defined.has(m[1]!), `${file}: --${m[1]}`).toBe(true);
    }
    // the accents the drawings pick by index
    for (const name of ["accent1", "accent2", "accent3", "white"]) expect(defined.has(name), name).toBe(true);
  });

  it("reduced motion stops every animation, and the page pauses them when it is hidden", () => {
    expect(html).toMatch(/@media \(prefers-reduced-motion:reduce\)\{[^@]*animation:none!important/);
    expect(html).toMatch(/html\[data-away\][^{]*\{animation-play-state:paused!important\}/);
  });

  it("uses no linear gradient, no drop shadow, no glow; a blur only on the near layer (requirements 25.1) and radial light only in the back-light flares", () => {
    expect(html).not.toMatch(/linear-gradient|drop-shadow|backdrop-filter/);
    // a blur is written in one rule, the `.near` layer's, and in no other
    const css = html.replace(/\/\*[\s\S]*?\*\//g, "");
    const blurs = [...css.matchAll(/([^{}]*)\{[^{}]*filter:\s*blur[^{}]*\}/g)].map((m) => m[1]!.trim());
    expect(blurs).toEqual([".near"]);
    // the near layers are the back-lights, the footlights and the row in front: nothing that carries a mark or a name
    for (const id of ["flares", "frontRow"]) expect(html).toMatch(new RegExp(`id="${id}" class="near"`));
    expect(html).toMatch(/class="footlights near"/);
    expect(html).not.toMatch(/class="near"[^>]*id="(?:stageJudges|seatJudges|placing|callBanner|seatStage|seatBox)"/);
    expect(css).toMatch(/\.near\{filter:blur\(3px\)\}/);
    // every ellipse gradient is light: the flares, the veil, the light spill of the stage and the vignette (25.20 to 25.22)
    for (const m of css.matchAll(/([^{}]*)\{[^{}]*radial-gradient\(ellipse[^{}]*\}/g)) expect(["#flares", "#veil", "#spill", ".vignette"]).toContain(m[1]!.trim());
    // nothing that covers text sits over the hint: the hint and the favourite line are outside the scene box
    expect(html).toMatch(/<\/div>\s*<p id="plateText"/);
    for (const m of html.matchAll(/box-shadow:([^;}]*)/g)) expect(m[1], m[0]).not.toMatch(/\d+px \d+px [1-9]\d*px (?!0)/);
  });
});

describe("confetti and sweets (H24)", () => {
  it("are as many as asked for up to the most, finite, inside the box, and the same for the same seed", () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer(), fc.double()), fc.oneof(fc.integer({ min: -5, max: 80 }), fc.double()), (seed, n) => {
        const pieces = confettiPieces(seed, n);
        const want = Number.isFinite(n) ? Math.min(MAX_PIECES, Math.max(0, Math.floor(n))) : 0;
        expect(pieces).toHaveLength(want);
        expect(confettiPieces(seed, n)).toEqual(pieces);
        for (const p of pieces) {
          expect(SWEETS).toContain(p.kind);
          expect(SWEET_COLOURS).toContain(p.colour);
          for (const v of [p.x, p.dx, p.rot, p.size, p.delay]) expect(Number.isFinite(v)).toBe(true);
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(100);
          expect(Math.abs(p.dx)).toBeLessThanOrEqual(30);
          expect(p.size).toBeGreaterThanOrEqual(14);
          expect(p.size).toBeLessThanOrEqual(24);
          expect(p.delay).toBeGreaterThanOrEqual(0);
          expect(p.delay).toBeLessThanOrEqual(400);
        }
      }),
      { numRuns: runs },
    );
  });

  it("differ from seed to seed", () => {
    const keys = new Set(Array.from({ length: 20 }, (_, s) => JSON.stringify(confettiPieces(s, 12))));
    expect(keys.size).toBeGreaterThan(15);
  });

  it("a cheer is good from 60 and not before; anything that is not a number is not", () => {
    expect(GOOD_CHEER).toBe(60);
    fc.assert(
      fc.property(fc.integer({ min: -20, max: 200 }), (total) => {
        expect(isGoodCheer(total)).toBe(total >= 60);
      }),
      { numRuns: runs },
    );
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constant(undefined), fc.constant(null), fc.constant(Number.NaN)), (v) => {
        expect(isGoodCheer(v)).toBe(false);
      }),
      { numRuns: runs },
    );
  });

  it("every sweet is a small outlined drawing in the palette's colours, hidden from screen readers", () => {
    for (const kind of SWEETS) {
      for (const colour of SWEET_COLOURS) {
        const svg = sweetSvg(kind, colour);
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain('aria-hidden="true"');
        expect(svg).toContain("var(--outline)");
        expect(svg).not.toMatch(/NaN|undefined|Infinity|#[0-9a-f]{3,6}\b/i);
      }
    }
  });
});
