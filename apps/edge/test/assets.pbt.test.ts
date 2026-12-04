import fc from "fast-check";
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { checkEntries, collectEntries, MAX_ASSET_BYTES, rewriteSpecifiers } from "../build/assets.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const seg = fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/);
const relPath = fc.tuple(fc.constantFrom("./", "../", "../../"), fc.array(seg, { minLength: 1, maxLength: 3 })).map(([up, parts]) => up + parts.join("/"));

describe("the browser build: .ts specifiers become .js", () => {
  it("every relative import and re-export ends in .js afterwards, whatever the quotes", () => {
    fc.assert(
      fc.property(relPath, fc.constantFrom('"', "'"), fc.constantFrom("import { a } from", "export * from", "import type { T } from", "import"), (path, q, head) => {
        const out = rewriteSpecifiers(`${head} ${q}${path}.ts${q};`);
        expect(out).toBe(`${head} ${q}${path}.js${q};`);
      }),
      { numRuns: runs },
    );
  });

  it("changes nothing else: bare specifiers, URLs, and strings that only end in .ts", () => {
    fc.assert(
      fc.property(seg, (name) => {
        const keep = [`import x from "${name}";`, `import("/mediapipe/${name}.mjs");`, `const f = "./${name}.ts";`, `fetch("https://h/${name}.ts")`, `from "@one-baton/${name}.ts"`];
        for (const line of keep) expect(rewriteSpecifiers(line)).toBe(line);
      }),
      { numRuns: runs },
    );
  });

  it("is idempotent", () => {
    fc.assert(fc.property(relPath, (path) => rewriteSpecifiers(rewriteSpecifiers(`import a from "${path}.ts"`)) === rewriteSpecifiers(`import a from "${path}.ts"`)), { numRuns: runs });
  });
});

describe("dist/edge from the real sources", () => {
  const scratch = mkdtempSync(join(tmpdir(), "edge-assets-"));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));
  const entries = collectEntries(root);

  it("has the page, the modules the page loads and Deploy Baton's board, and no import points at a file that is not there", () => {
    expect(checkEntries(entries)).toEqual([]);
    const paths = entries.map((e) => e.path);
    for (const p of ["index.html", "hall.html", "src/client/hall.js", "src/client/halldraw.js", "src/client/hallround.js", "src/client/hallcamera.js", "src/client/camera.js", "src/client/cheer.js", "src/client/skeleton.js", "src/client/voice.js", "src/shared/poses.js", "src/shared/contest.js", "src/shared/round.js", "src/shared/posedata.js", "src/shared/moderation.js", "src/copy/hall.js", "board/board.js", "board/board-client.js", "_headers"]) expect(paths).toContain(p);
  });

  it("emits no .ts file, loads the .js entry, and sends none of the server-side code or the archived ghost", () => {
    const paths = entries.map((e) => e.path);
    expect(paths.filter((p) => p.endsWith(".ts"))).toEqual([]);
    expect(paths.filter((p) => /^src\/(game|http|judge)\//.test(p))).toEqual([]);
    // the archived ghost's face model is not shipped; the tag team's pose estimator is, from /vendor/ only (requirements 22.20)
    expect(paths.filter((p) => /face|noppera/.test(p))).toEqual([]);
    expect(paths.filter((p) => /mediapipe/.test(p) && !p.startsWith("vendor/mediapipe/"))).toEqual([]);
    expect(paths.filter((p) => /models/.test(p) && p !== "vendor/models/pose_landmarker_lite.task")).toEqual([]);
    const html = entries.find((e) => e.path === "index.html") as { text: string };
    expect(html.text).toContain('src="/src/client/hall.js"');
    expect(html.text).not.toContain("hall.ts");
  });

  it("the page's modules import no server code, and the page has no text box but the name field", () => {
    for (const e of entries) {
      if (!("text" in e) || !e.path.startsWith("src/")) continue;
      expect(e.text, e.path).not.toMatch(/\.\.\/(game|http|judge)\//);
    }
    const html = (entries.find((e) => e.path === "index.html") as { text: string }).text;
    expect([...html.matchAll(/<(input|textarea)\b/g)]).toHaveLength(1);
    expect(html).toContain('id="nameField"');
  });

  it("a file over the Static Assets limit is reported", () => {
    const big = join(scratch, "big.bin");
    writeFileSync(big, "");
    truncateSync(big, MAX_ASSET_BYTES + 1); // a sparse file: the check reads only the size
    const problems = checkEntries([...entries, { path: "models/big.bin", from: big }]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("models/big.bin");
  });
});
