import fc from "fast-check";
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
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
  const site = mkdtempSync(join(tmpdir(), "edge-site-"));
  for (const f of ["models/face_landmarker.task", "mediapipe/vision_bundle.mjs", "mediapipe/wasm/vision_wasm_internal.wasm"]) {
    mkdirSync(dirname(join(site, f)), { recursive: true });
    writeFileSync(join(site, f), "x");
  }
  afterAll(() => rmSync(site, { recursive: true, force: true }));
  const entries = collectEntries(root, site);

  it("has the page, the modules the page loads, the model and the wasm, and no import points at a file that is not there", () => {
    expect(checkEntries(entries)).toEqual([]);
    const paths = entries.map((e) => e.path);
    for (const p of ["index.html", "src/client/main.js", "src/face/pose.js", "src/copy/index.js", "board/board.js", "board/board-client.js", "models/face_landmarker.task", "mediapipe/wasm/vision_wasm_internal.wasm", "_headers"]) expect(paths).toContain(p);
  });

  it("emits no .ts file, loads the .js entry, and sends none of the server-side code", () => {
    const paths = entries.map((e) => e.path);
    expect(paths.filter((p) => p.endsWith(".ts"))).toEqual([]);
    expect(paths.filter((p) => p.startsWith("src/game/") || p.startsWith("src/http/"))).toEqual([]);
    const html = entries.find((e) => e.path === "index.html") as { text: string };
    expect(html.text).toContain('src="/src/client/main.js"');
    expect(html.text).not.toContain("main.ts");
  });

  it("a file over the Static Assets limit is reported", () => {
    const big = join(site, "big.bin");
    writeFileSync(big, "");
    truncateSync(big, MAX_ASSET_BYTES + 1); // a sparse file: the check reads only the size
    const problems = checkEntries([...entries, { path: "models/big.bin", from: big }]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("models/big.bin");
  });
});
