import { createHash, randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { createClient } from "./client.ts";
import { formatCheck, formatPass, formatStatus, formatTake, type Line } from "./lines.ts";
import { normalizeName, validKey, validToken } from "./names.ts";

export interface RunResult {
  /** 0: holds it / done. 1: not the holder, queued, lost, stale, or refused. 2: wrong use, or the server cannot be reached. */
  code: number;
  out: string;
  err: string;
}

export type Env = Readonly<Record<string, string | undefined>>;

export interface RunOptions {
  /** Waits between tries of a failed connection. Tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => string;
  /** Appends to the file named by `GITHUB_OUTPUT`. Tests pass their own, so that no file is touched. */
  appendFile?: (path: string, text: string) => void;
}

const DEFAULT_URL = "http://127.0.0.1:5180";
const USAGE =
  "usage: baton status <token> | baton take <token> | baton pass <token> [@name] | baton check <token> --fence <n>   [--as name] [--key key]";

const set = (v: string | undefined): v is string => v !== undefined && v !== "";

/**
 * The idempotency key of one request. Pure: the random part is a parameter.
 * `--key`, else `BATON_KEY`, else (in GitHub Actions) one derived from `GITHUB_RUN_ID`, else one random key per run of the command.
 *
 * The derived key is `gha:<run id>:<command>:<hash>`. The hash covers the token, the caller, the named next holder (a release has
 * none) and the attempt `GITHUB_RUN_ATTEMPT` (when it is set), as a JSON object with only the fields that exist, so that no choice of
 * `:` in a name can make two requests look alike. A take and a pass of one run, two jobs of one run, a release and a named pass,
 * and two attempts of one run all get different keys. One attempt keeps one key, so it never takes or queues twice. A re-run is a new
 * attempt: it decides afresh, and the kit still queues a name once and answers `already-holding` to a holder (Requirement 8.14).
 */
export function deriveKey(input: {
  command: "take" | "pass";
  token: string;
  who: string;
  /** The named next holder of a pass. Left out for a take and for a release. */
  target?: string | undefined;
  flagKey?: string | undefined;
  env: Env;
  random?: () => string;
}): string {
  if (set(input.flagKey)) return input.flagKey;
  if (set(input.env.BATON_KEY)) return input.env.BATON_KEY;
  const runId = input.env.GITHUB_RUN_ID;
  if (set(runId)) {
    const parts: Record<string, string> = { token: input.token, who: input.who };
    if (input.target !== undefined) parts.target = input.target;
    if (set(input.env.GITHUB_RUN_ATTEMPT)) parts.attempt = input.env.GITHUB_RUN_ATTEMPT;
    const hash = createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
    const plain = `gha:${runId}:${input.command}:${hash}`;
    if (validKey(plain)) return plain;
    // A run id that is odd or very long: hash everything. The prefix keeps this form apart from the one above.
    return `gha-h:${createHash("sha256").update(JSON.stringify({ runId, command: input.command, ...parts })).digest("hex")}`;
  }
  return `cli:${(input.random ?? randomUUID)()}`;
}

function parseArgs(argv: readonly string[]): { positional: string[]; as?: string; key?: string; fence?: string } | string {
  const out: { positional: string[]; as?: string; key?: string; fence?: string } = { positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const m = /^--(as|key|fence)(?:=(.*))?$/.exec(a);
    if (m) {
      const value = m[2] !== undefined ? m[2] : argv[++i];
      if (value === undefined) return `${a} needs a value`;
      out[m[1] as "as" | "key" | "fence"] = value;
    } else if (a.startsWith("--")) {
      return `unknown option ${a}`;
    } else {
      out.positional.push(a);
    }
  }
  return out;
}

export async function run(argv: readonly string[], env: Env, fetchFn: typeof fetch = fetch, options: RunOptions = {}): Promise<RunResult> {
  const done = (code: number, out = "", err = ""): RunResult => ({ code, out: out ? `${out}\n` : "", err: err ? `${err}\n` : "" });
  const usage = (why: string) => done(2, "", `${why}\n${USAGE}`);
  const show = (line: Line): RunResult => (line.stream === "out" ? done(line.code, line.text) : done(line.code, "", line.text));

  const args = parseArgs(argv);
  if (typeof args === "string") return usage(args);
  const [command, token, target, ...extra] = args.positional;
  if (command !== "status" && command !== "take" && command !== "pass" && command !== "check") return usage(command ? `unknown command ${command}` : "no command");
  if (!validToken(token)) return usage("a token id is needed (letters, digits and . _ : / -)");
  // `pass <token> @name` names the next holder. `pass <token>` releases: to the head of the queue, or let go.
  if (extra.length > 0 || (command !== "pass" && target !== undefined)) return usage("wrong number of arguments");

  let fence = 0;
  if (command === "check") {
    if (args.fence === undefined || !/^\d{1,15}$/.test(args.fence)) return usage("--fence needs a whole number from 0 up");
    fence = Number(args.fence);
  } else if (args.fence !== undefined) {
    return usage("--fence is only for check");
  }

  let client: ReturnType<typeof createClient>;
  try {
    client = createClient({
      url: set(env.BATON_URL) ? env.BATON_URL : DEFAULT_URL,
      fetch: fetchFn,
      ...(options.sleep ? { sleep: options.sleep } : {}),
    });
  } catch {
    return usage("BATON_URL is not a URL");
  }

  // The caller's name comes from --as or BATON_AS. Never from the machine.
  let who = "";
  if (command !== "status") {
    const raw = args.as !== undefined ? args.as : env.BATON_AS;
    if (!set(raw)) return usage("who are you? use --as or BATON_AS");
    const name = normalizeName(raw);
    if (!name) return usage(`"${raw}" is not a name (letters, digits and . _ : -, up to 64)`);
    who = name;
  }
  let next: string | undefined;
  if (command === "pass" && target !== undefined) {
    const name = normalizeName(target);
    if (!name) return usage(`"${target}" is not a name`);
    next = name;
  }

  if (command === "status") {
    const r = await client.status(token);
    return "unreachable" in r ? done(2, "", r.unreachable) : show(formatStatus(r.answer));
  }

  if (command === "check") {
    const r = await client.check(token, who, fence);
    return "unreachable" in r ? done(2, "", r.unreachable) : show(formatCheck(r.answer));
  }

  const key = deriveKey({ command, token, who, target: next, flagKey: args.key, env, ...(options.random ? { random: options.random } : {}) });

  if (command === "pass") {
    const r = await client.pass(token, who, next, key);
    return "unreachable" in r ? done(2, "", r.unreachable) : show(formatPass(r.answer));
  }

  // take. The core has already judged the answer against the token as it is now (an old `received` that is no longer true
  // comes back as `lost`), so there is no second request here.
  const r = await client.take(token, who, key);
  if ("unreachable" in r) return done(2, "", r.unreachable);
  const line = formatTake(r.answer, who);
  const output = env.GITHUB_OUTPUT;
  if (line.code === 0 && set(output)) {
    // A job that holds the token hands its fence to the next step.
    try {
      (options.appendFile ?? appendFileSync)(output, `fence=${r.answer.fence}\n`);
    } catch (e) {
      return done(2, "", `cannot write GITHUB_OUTPUT (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return show(line);
}
