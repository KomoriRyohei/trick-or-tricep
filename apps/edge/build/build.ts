/**
 * Writes dist/edge. Run by scripts/build-edge.sh, after scripts/build-site.sh.
 *   node apps/edge/build/build.ts
 */
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkEntries, collectEntries } from "./assets.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const site = join(root, "dist", "site");
const out = join(root, "dist", "edge");

if (!existsSync(join(site, "models", "face_landmarker.task"))) {
  console.error("dist/site is missing the face model. Run scripts/build-site.sh first.");
  process.exit(1);
}

const entries = collectEntries(root, site);
const problems = checkEntries(entries);
if (problems.length > 0) {
  for (const p of problems) console.error(p);
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
for (const e of entries) {
  const target = join(out, e.path);
  mkdirSync(dirname(target), { recursive: true });
  if ("text" in e) writeFileSync(target, e.text);
  else copyFileSync(e.from, target);
}
console.log(`built dist/edge: ${entries.length} files`);
