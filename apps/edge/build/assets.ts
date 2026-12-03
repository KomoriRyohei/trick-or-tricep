/**
 * What goes into dist/edge, the Static Assets directory of the Worker.
 *
 * The Node server sends the browser the same `.ts` sources as the tests, with the types stripped on the fly. Static Assets
 * cannot do that, and it picks the Content-Type from the file extension (a `.ts` file would not get a JavaScript type).
 * So the build strips the types once (`stripTypeScriptTypes`), writes `.js` files, and rewrites the relative import
 * specifiers and the page's script tag from `.ts` to `.js`. Specifiers are the only thing rewritten.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join, relative } from "node:path";
import { BOARD_FILES } from "../../deploy-baton/src/board-page.ts";

/** Static Assets: the largest file a Worker version may hold (25 MiB, Workers Free and Paid). */
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

/** The source folders of the ghost that the browser loads. The server-side folders (game, http) are not sent. */
export const BROWSER_DIRS = ["client", "face", "copy"] as const;

export type Entry = { path: string; text: string } | { path: string; from: string };

/** `from "./x.ts"` and `import "./x.ts"` become `.js`. Bare specifiers, URLs and other strings are left alone. */
export function rewriteSpecifiers(js: string): string {
  return js.replace(/(\bfrom\s*|\bimport\s*)(["'])(\.{1,2}\/[^"'\n]*)\.ts\2/g, "$1$2$3.js$2");
}

export const stripAndRewrite = (source: string): string => rewriteSpecifiers(stripTypeScriptTypes(source));

/** The relative specifiers a module imports (static imports and re-exports). */
export function relativeImports(js: string): string[] {
  return [...js.matchAll(/(?:\bfrom\s*|\bimport\s*)(["'])(\.{1,2}\/[^"'\n]*)\1/g)].map((m) => m[2]!);
}

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));

/** Cache and security headers for the folders that never change under one name. (`_headers` is read by Static Assets, not served.) */
export const HEADERS_FILE = `/mediapipe/*
  Cache-Control: public, max-age=86400
/models/*
  Cache-Control: public, max-age=86400
`;

/**
 * Every file of dist/edge. `site` is dist/site (scripts/build-site.sh): the MediaPipe runtime and the face model, which are
 * copied as they are and served from our own origin.
 */
export function collectEntries(repoRoot: string, siteDir: string): Entry[] {
  const noppera = join(repoRoot, "apps", "noppera");
  const entries: Entry[] = [];

  const html = readFileSync(join(noppera, "index.html"), "utf8");
  if (!html.includes('src="/src/client/main.ts"')) throw new Error("index.html no longer loads /src/client/main.ts; update build/assets.ts");
  entries.push({ path: "index.html", text: html.replace('src="/src/client/main.ts"', 'src="/src/client/main.js"') });

  for (const dir of BROWSER_DIRS) {
    const root = join(noppera, "src", dir);
    for (const file of walk(root).filter((f) => f.endsWith(".ts"))) {
      const rel = relative(join(noppera, "src"), file).split(/[\\/]/).join("/");
      entries.push({ path: `src/${rel.slice(0, -3)}.js`, text: stripAndRewrite(readFileSync(file, "utf8")) });
    }
  }

  // The script of Deploy Baton's board (/baton): board.ts and board-client.ts, served as /board/*.js.
  for (const name of BOARD_FILES) {
    const source = readFileSync(join(repoRoot, "apps", "deploy-baton", "src", `${name}.ts`), "utf8");
    entries.push({ path: `board/${name}.js`, text: stripAndRewrite(source) });
  }

  for (const file of walk(siteDir)) {
    entries.push({ path: relative(siteDir, file).split(/[\\/]/).join("/"), from: file });
  }
  entries.push({ path: "_headers", text: HEADERS_FILE });
  return entries;
}

/** Problems that would make the deploy fail or the page break: a file over the limit, an import that nothing provides. */
export function checkEntries(entries: readonly Entry[]): string[] {
  const problems: string[] = [];
  const paths = new Set(entries.map((e) => e.path));
  for (const e of entries) {
    const size = "text" in e ? Buffer.byteLength(e.text) : statSync(e.from).size;
    if (size > MAX_ASSET_BYTES) problems.push(`${e.path} is ${size} bytes, over the Static Assets limit of ${MAX_ASSET_BYTES}`);
    if ("text" in e && (e.path.startsWith("src/") || e.path.startsWith("board/"))) {
      for (const spec of relativeImports(e.text)) {
        const target = new URL(spec, `https://x/${e.path}`).pathname.slice(1);
        if (!paths.has(target)) problems.push(`${e.path} imports ${spec}, which is not in the build (${target})`);
      }
    }
  }
  for (const needed of ["index.html", "src/client/main.js", "board/board-client.js", "board/board.js", "models/face_landmarker.task", "mediapipe/vision_bundle.mjs"]) {
    if (!paths.has(needed)) problems.push(`${needed} is missing`);
  }
  return problems;
}
