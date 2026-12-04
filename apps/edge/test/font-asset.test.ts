import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkEntries, collectEntries, HEADERS_FILE } from "../build/assets.ts";

// The edge build carries the page's one web font (requirements 24.9, design H23).
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("the font in dist/edge", () => {
  const entries = collectEntries(root);

  it("is an entry at fonts/fredoka-600-latin.woff2, copied from the app's own folder, and the page asks for that path", () => {
    const font = entries.find((e) => e.path === "fonts/fredoka-600-latin.woff2");
    expect(font).toBeDefined();
    expect("from" in font!).toBe(true);
    if ("from" in font!) expect(statSync(font.from).size).toBeGreaterThan(1000);
    const page = entries.find((e) => e.path === "index.html") as { text: string };
    expect(page.text).toContain('url("/fonts/fredoka-600-latin.woff2")');
    expect(checkEntries(entries)).toEqual([]);
  });

  it("is cached for a day and every asset is still nosniff", () => {
    expect(HEADERS_FILE).toContain("X-Content-Type-Options: nosniff");
    expect(HEADERS_FILE).toMatch(/\/fonts\/\*\n\s+Cache-Control: public, max-age=86400/);
  });

  it("the build has no entry that points at another origin", () => {
    for (const e of entries) {
      if (!("text" in e) || !/\.(html|css)$/.test(e.path)) continue;
      expect(e.text.replace(/xmlns=(?:'[^']*'|"[^"]*")/g, ""), e.path).not.toMatch(/https?:\/\//i);
    }
  });
});
