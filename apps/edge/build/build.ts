/**
 * Writes dist/edge. Run by scripts/build-edge.sh.
 *   node apps/edge/build/build.ts
 */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkEntries, collectEntries } from "./assets.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const out = join(root, "dist", "edge");

const entries = collectEntries(root);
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
