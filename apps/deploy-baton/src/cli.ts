import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { createClient } from "./client.ts";
import { formatCheck, formatPass, formatStatus, formatTake, type Line } from "./lines.ts";
import { normalizeName, validKey, validToken } from "./names.ts";
import { claimsOf } from "./token-claims.ts";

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
  /** Reads the file of `--token-file`. Tests pass their own, so that no file is touched. */
  readFile?: (path: string) => string;
  /** The clock for `baton token issue` and `inspect` (expiry). Default `Date.now`. */
  now?: () => number;
}

const DEFAULT_URL = "http://127.0.0.1:5180";
const USAGE =
  "usage: baton status <token> | baton take <token> | baton pass <token> [@name] | baton check <token> --fence <n>   [--as name] [--key key] [--token-file path]\n" +
  "       baton token issue --team <team> --name <name> --kind <person|ci|agent> [--days <n>] [--scope <prefix>]...   (reads BATON_AUTH_SECRETS)\n" +
  "       baton token inspect <team token>";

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

function parseArgs(argv: readonly string[]): { positional: string[]; as?: string; key?: string; fence?: string; tokenFile?: string } | string {
  const out: { positional: string[]; as?: string; key?: string; fence?: string; tokenFile?: string } = { positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const m = /^--(as|key|fence|token-file)(?:=(.*))?$/.exec(a);
    if (m) {
      const value = m[2] !== undefined ? m[2] : argv[++i];
      if (value === undefined) return `${a} needs a value`;
      if (m[1] === "token-file") out.tokenFile = value;
      else out[m[1] as "as" | "key" | "fence"] = value;
    } else if (a.startsWith("--")) {
      return `unknown option ${a}`;
    } else {
      out.positional.push(a);
    }
  }
  return out;
}

const finish = (code: number, out = "", err = ""): RunResult => ({ code, out: out ? `${out}\n` : "", err: err ? `${err}\n` : "" });

const DAY_MS = 86_400_000;

/**
 * `baton token issue` and `baton token inspect`: for a team's admin, offline. No server is called and no file is written.
 * Only `issue` loads the kit (a dynamic import), so every other command still runs on a machine that has only Node.
 */
async function runToken(argv: readonly string[], env: Env, options: RunOptions): Promise<RunResult> {
  const usage = (why: string) => finish(2, "", `${why}\n${USAGE}`);
  const now = options.now ?? Date.now;
  const [sub, ...rest] = argv;

  if (sub === "inspect") {
    if (rest.length !== 1) return usage("baton token inspect needs one token");
    const claims = claimsOf(rest[0]);
    if (!claims) return finish(1, "", "not a baton token (it looks like obk_v1.<claims>.<mac>)");
    const expired = claims.expiresAt !== undefined && now() >= claims.expiresAt;
    return finish(
      0,
      [
        `team: ${claims.team}`,
        `name: ${claims.name}`,
        `kind: ${claims.kind}`,
        `expires: ${claims.expiresAt === undefined ? "never" : new Date(claims.expiresAt).toISOString()}${expired ? " (expired)" : ""}`,
        `scope: ${claims.scope ? claims.scope.join(", ") : "none"}`,
        "signature not checked (this command has no secrets)",
      ].join("\n"),
    );
  }

  if (sub === "issue") {
    const flags: { team?: string; name?: string; kind?: string; days?: string; scope: string[] } = { scope: [] };
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]!;
      const m = /^--(team|name|kind|days|scope)(?:=(.*))?$/.exec(a);
      if (!m) return usage(a.startsWith("--") ? `unknown option ${a}` : `unexpected argument ${a}`);
      const value = m[2] !== undefined ? m[2] : rest[++i];
      if (value === undefined) return usage(`${a} needs a value`);
      if (m[1] === "scope") flags.scope.push(...value.split(",").map((s) => s.trim()).filter((s) => s !== ""));
      else flags[m[1] as "team" | "name" | "kind" | "days"] = value;
    }
    if (flags.team === undefined || flags.name === undefined || flags.kind === undefined) return usage("--team, --name and --kind are needed");
    if (flags.team === "playground") return usage('the team "playground" is the open namespace and cannot be issued');
    const daysText = flags.days ?? "30";
    const days = /^\d{1,4}$/.test(daysText) ? Number(daysText) : Number.NaN;
    if (!Number.isInteger(days) || days < 1 || days > 3650) return usage("--days must be a whole number from 1 to 3650");
    const secrets = (env.BATON_AUTH_SECRETS ?? "").split(",").map((s) => s.trim()).filter((s) => s !== "");
    if (secrets.length === 0) return usage("BATON_AUTH_SECRETS is not set (comma-separated; the first secret signs)");

    let kit: typeof import("@one-baton/kit");
    try {
      kit = await import("@one-baton/kit");
    } catch (e) {
      return finish(2, "", `baton token issue needs the workspace installed (corepack pnpm install): ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const expiresAt = now() + days * DAY_MS;
      const token = kit.createCallerAuth({ secrets, now }).issue({
        team: flags.team,
        name: flags.name,
        kind: flags.kind as "person" | "ci" | "agent",
        expiresAt,
        ...(flags.scope.length > 0 ? { scope: flags.scope } : {}),
      });
      const note = `issued for ${flags.team}/${flags.name} (${flags.kind}), expires ${new Date(expiresAt).toISOString().slice(0, 10)}${flags.scope.length > 0 ? `, scope ${flags.scope.join(", ")}` : ""}. Shown once: keep it in a secret store. Whoever has it is ${flags.name}.`;
      return finish(0, token, note);
    } catch (e) {
      return usage(e instanceof Error ? e.message : String(e));
    }
  }

  return usage(sub ? `unknown token command ${sub}` : "baton token needs issue or inspect");
}

export async function run(argv: readonly string[], env: Env, fetchFn: typeof fetch = fetch, options: RunOptions = {}): Promise<RunResult> {
  if (argv[0] === "token") return runToken(argv.slice(1), env, options);

  const done = finish;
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

  // A team token (Requirement 21): `--token-file` over BATON_TOKEN. Its claims are read here only to learn the name; the server verifies it.
  let credential: string | undefined;
  if (args.tokenFile !== undefined) {
    try {
      credential = (options.readFile ?? ((p: string) => readFileSync(p, "utf8")))(args.tokenFile).split(/\r?\n/)[0]!.trim();
    } catch (e) {
      return usage(`cannot read the token file (${e instanceof Error ? e.message : String(e)})`);
    }
    if (credential === "") return usage("the token file is empty");
  } else if (set(env.BATON_TOKEN)) {
    credential = env.BATON_TOKEN.trim();
  }
  const claims = credential === undefined ? null : claimsOf(credential);
  if (credential !== undefined && !claims) return usage("the token is not a baton token (it looks like obk_v1.<claims>.<mac>)");

  let client: ReturnType<typeof createClient>;
  try {
    client = createClient({
      url: set(env.BATON_URL) ? env.BATON_URL : DEFAULT_URL,
      fetch: fetchFn,
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(credential !== undefined ? { token: credential } : {}),
    });
  } catch {
    return usage("BATON_URL is not a URL");
  }

  // The caller's name comes from the token, or else from --as or BATON_AS. Never from the machine.
  let who = "";
  if (command !== "status") {
    const raw = args.as !== undefined ? args.as : env.BATON_AS;
    if (claims) {
      const fromToken = normalizeName(claims.name);
      if (!fromToken) return usage(`the token's name "${claims.name}" is not a name (letters, digits and . _ : -, up to 64)`);
      // --as is optional with a token, and must match if given.
      if (set(raw) && normalizeName(raw) !== fromToken) return usage(`"${raw}" does not match the name in the token ("${fromToken}")`);
      who = fromToken;
    } else {
      if (!set(raw)) return usage("who are you? use --as or BATON_AS (or a team token)");
      const name = normalizeName(raw);
      if (!name) return usage(`"${raw}" is not a name (letters, digits and . _ : -, up to 64)`);
      who = name;
    }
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
