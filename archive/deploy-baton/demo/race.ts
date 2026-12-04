import { pathToFileURL } from "node:url";
import { run, type Env } from "../src/cli.ts";

const USAGE = "usage: node demo/race.ts --as <name> [--at <epoch ms>] [--token <id>]";

/**
 * Wait until `--at`, then run the same `baton take` as the CLI. Two terminals given the same `--at` and `--token`
 * send their takes in the same instant. Prints one line: `<name>: <the answer>`.
 */
export async function race(argv: readonly string[], env: Env, fetchFn: typeof fetch = fetch): Promise<{ code: number; line: string }> {
  const opts: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]!;
    const value = argv[i + 1];
    if (!["--as", "--at", "--token"].includes(flag) || value === undefined) return { code: 2, line: `${USAGE}` };
    opts[flag.slice(2)] = value;
  }
  const name = opts.as;
  if (!name) return { code: 2, line: USAGE };
  const at = opts.at === undefined ? 0 : Number(opts.at);
  if (!Number.isFinite(at)) return { code: 2, line: `--at must be a time in milliseconds since 1970. ${USAGE}` };

  // Timers can fire a little early, so check the clock again until the instant has come.
  for (let wait = at - Date.now(); wait > 0; wait = at - Date.now()) await new Promise((r) => setTimeout(r, wait));

  const result = await run(["take", opts.token ?? "deploy:demo", "--as", name], env, fetchFn);
  const answer = (result.out || result.err).trim().split("\n")[0] ?? "";
  return { code: result.code, line: `${name}: ${answer}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, line } = await race(process.argv.slice(2), process.env);
  console.log(line);
  process.exitCode = code;
}
