import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { acceptFence } from "../src/fence.ts";

/**
 * An example of a deploy target that keeps a guard: it deploys only with a fence that is not lower than the highest
 * it has accepted, and refuses a stale one. `node demo/deploy.ts --target web --fence 4 [--state <file>]`.
 *
 * A real target must also make "read the highest, compare, write the highest" atomic (a lock, or a conditional write),
 * and should ask `baton check` right before it acts. This example is single-process and does neither.
 */

const USAGE = "usage: node demo/deploy.ts --target <name> --fence <n> [--state <file>]";

/** Where the highest accepted fence is kept. A function pair, so that a test needs no file. */
export interface Io {
  read(): string | null;
  write(text: string): void;
}

export interface DeployArgs {
  target: string;
  fence: string;
  state?: string;
}

export function parseDeployArgs(argv: readonly string[]): DeployArgs | string {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]!;
    const value = argv[i + 1];
    if (!["--target", "--fence", "--state"].includes(flag) || value === undefined) return `bad arguments. ${USAGE}`;
    out[flag.slice(2)] = value;
  }
  if (out.target === undefined || !/^[A-Za-z0-9._-]{1,64}$/.test(out.target)) return `--target is a name of letters, digits and . _ -. ${USAGE}`;
  if (out.fence === undefined) return `--fence is needed. ${USAGE}`;
  return { target: out.target, fence: out.fence, ...(out.state === undefined ? {} : { state: out.state }) };
}

export function deploy(argv: readonly string[], io: Io): { code: number; line: string } {
  const args = parseDeployArgs(argv);
  if (typeof args === "string") return { code: 2, line: args };

  const stored = io.read();
  let highest: number | null = null;
  if (stored !== null && stored.trim() !== "") {
    if (!/^\d+$/.test(stored.trim())) return { code: 2, line: "the state is not a number; refusing to guess" };
    highest = Number(stored.trim());
  }

  // A fence that is not written as a whole number is passed on as it is, and the guard calls it invalid.
  const fence: unknown = /^\d{1,15}$/.test(args.fence) ? Number(args.fence) : args.fence;
  const r = acceptFence(highest, fence);
  if (!r.ok) {
    return { code: 1, line: r.reason === "stale" ? `refused: stale fence ${args.fence} (highest accepted ${r.highest})` : "refused: invalid fence" };
  }
  io.write(String(r.highest));
  return { code: 0, line: `deployed ${args.target} with fence ${r.highest}` };
}

function fileIo(path: string): Io {
  return {
    read: () => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return null;
      }
    },
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseDeployArgs(process.argv.slice(2));
  if (typeof args === "string") {
    console.error(args);
    process.exit(2);
  }
  const { code, line } = deploy(process.argv.slice(2), fileIo(args.state ?? `dist/deploy-baton/${args.target}.fence`));
  (code === 0 ? console.log : console.error)(line);
  process.exitCode = code;
}
