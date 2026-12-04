/**
 * What goes into dist/edge, the Static Assets directory of the Worker.
 *
 * The Node server sends the browser the same `.ts` sources as the tests, with the types stripped on the fly. Static Assets
 * cannot do that, and it picks the Content-Type from the file extension (a `.ts` file would not get a JavaScript type).
 * So the build strips the types once (`stripTypeScriptTypes`), writes `.js` files, and rewrites the relative import
 * specifiers and the page's script tag from `.ts` to `.js`. Specifiers are the only thing rewritten.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join, relative } from "node:path";
import { BOARD_FILES } from "../../../archive/deploy-baton/src/board-page.ts";

/** Static Assets: the largest file a Worker version may hold (25 MiB, Workers Free and Paid). */
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

/** The source folders of Bone Classic that the browser loads. The server-side folders (game, http, judge) are not sent. */
export const BROWSER_DIRS = ["client", "shared", "copy"] as const;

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

/** Headers for every asset. (`_headers` is read by Static Assets, not served.) */
export const HEADERS_FILE = `/*
  X-Content-Type-Options: nosniff

/fonts/*
  Cache-Control: public, max-age=86400
`;

/** Every file of dist/edge. */
export function collectEntries(repoRoot: string): Entry[] {
  const bone = join(repoRoot, "apps", "bone-classic");
  const entries: Entry[] = [];

  // The hall (requirements 23) is the page at "/": hall.html is written as index.html. `/hall` (the first build's links) is the same page.
  const hall = readFileSync(join(bone, "hall.html"), "utf8");
  if (!hall.includes('src="/src/client/hall.ts"')) throw new Error("hall.html no longer loads /src/client/hall.ts; update build/assets.ts");
  const page = hall.replace('src="/src/client/hall.ts"', 'src="/src/client/hall.js"');
  entries.push({ path: "index.html", text: page });
  entries.push({ path: "hall.html", text: page });

  for (const dir of BROWSER_DIRS) {
    const root = join(bone, "src", dir);
    for (const file of walk(root).filter((f) => f.endsWith(".ts"))) {
      const rel = relative(join(bone, "src"), file).split(/[\\/]/).join("/");
      entries.push({ path: `src/${rel.slice(0, -3)}.js`, text: stripAndRewrite(readFileSync(file, "utf8")) });
    }
  }

  // The script of Deploy Baton's board (/baton): board.ts and board-client.ts, served as /board/*.js.
  for (const name of BOARD_FILES) {
    const source = readFileSync(join(repoRoot, "archive", "deploy-baton", "src", `${name}.ts`), "utf8");
    entries.push({ path: `board/${name}.js`, text: stripAndRewrite(source) });
  }

  // The tag team's pose estimator (requirements 22.20): the runtime and the lite pose model that scripts/build-site.sh put in
  // dist/site, served as /vendor/... so that the page never asks a third party. Not there (build-site.sh not run): left out, and
  // the page says the camera could not be used and plays on without it.
  const site = join(repoRoot, "dist", "site");
  const runtime = join(site, "mediapipe");
  if (existsSync(join(runtime, "vision_bundle.mjs"))) {
    for (const file of walk(runtime)) entries.push({ path: `vendor/mediapipe/${relative(runtime, file).split(/[\\/]/).join("/")}`, from: file });
  }
  const pose = join(site, "models", "pose_landmarker_lite.task");
  if (existsSync(pose)) entries.push({ path: "vendor/models/pose_landmarker_lite.task", from: pose });

  // The page's one web font (requirements 24.9), served from this origin as /fonts/<name>.woff2 (Static Assets answers it without starting the Worker).
  const fonts = join(bone, "fonts");
  if (existsSync(fonts)) {
    for (const file of walk(fonts).filter((f) => f.endsWith(".woff2"))) entries.push({ path: `fonts/${relative(fonts, file).split(/[\\/]/).join("/")}`, from: file });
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
  for (const needed of ["index.html", "hall.html", "src/client/hall.js", "src/shared/poses.js", "src/shared/contest.js", "src/copy/hall.js", "src/shared/party.js", "fonts/fredoka-600-latin.woff2", "board/board-client.js", "board/board.js"]) {
    if (!paths.has(needed)) problems.push(`${needed} is missing`);
  }
  return problems;
}
