import { randomUUID } from "node:crypto";
import { createClient, type ClientResult } from "./client.ts";
import { formatPass, formatStatus, formatTake, type Answer, type Line } from "./lines.ts";
import { normalizeName, validKey, validToken } from "./names.ts";
import { claimsOf } from "./token-claims.ts";

/**
 * The four tools of the MCP server, as plain functions. An agent is a caller like any other: every tool sends its request to the
 * local baton server through the same client as the CLI, so the agent, a human at a terminal and a CI job contend for the same
 * token under the same rules. Nothing here opens a store or runs the rules; the server does.
 *
 * The functions take their dependencies, so a test calls them with no process. The file that registers them with the protocol
 * library is `bin/mcp.ts`, and it is the only file that imports that library.
 */

/** What a tool returns: a short line, the server's answer, and whether the call did not give what was asked. */
export interface ToolResult {
  text: string;
  structured: Record<string, unknown>;
  isError: boolean;
}

export interface ToolDeps {
  /** The baton server, for example `http://127.0.0.1:5180`. */
  url: string;
  /** The caller's name: the only name these tools ever send. Never an argument. With a `token` it is optional and must match the token's name. */
  as?: string;
  /**
   * A team token (BATON_TOKEN of the MCP process). Its kind must be `agent`. The name is then the token's name, and the token is sent
   * as the Authorization header of every request. Never an argument of a tool.
   */
  token?: string;
  fetch?: typeof fetch;
  /** The random part of a key made for a call that was not given one. */
  random?: () => string;
  /** The clock and the wait, for `at`. Tests pass their own. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** `baton_take` waits for `at`, but never more than this far ahead: a tool call that hangs for an hour helps nobody. */
export const MAX_AT_AHEAD_MS = 5 * 60_000;

const asObject = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A refusal made here, before anything is sent. The reason is for the agent's log; the line is the same as the server's. */
const refuse = (reason: string): ToolResult => ({ text: "refused: bad-input", structured: { error: "bad-input", reason }, isError: true });

const fromLine = (line: Line, answer: Answer, extra: Record<string, unknown> = {}): ToolResult => ({
  text: line.text,
  structured: { ...answer, ...extra },
  isError: line.code !== 0,
});

const unreachable = (reason: string): ToolResult => ({ text: reason, structured: { error: "unreachable", reason }, isError: true });

/** Throws if `deps.as` is not a name, or `deps.url` is not a URL: the server that makes the tools must not start. */
export function createTools(deps: ToolDeps) {
  // The name comes from the token when there is one (it must be an agent's), else from `as`. Never from a tool's arguments.
  let resolved: string | null;
  if (deps.token) {
    const claims = claimsOf(deps.token);
    if (!claims) throw new TypeError("BATON_TOKEN is not a baton token (it looks like obk_v1.<claims>.<mac>)");
    if (claims.kind !== "agent") throw new TypeError(`BATON_TOKEN is a token for a ${claims.kind}, not for an agent. Ask your admin for a token with --kind agent`);
    resolved = normalizeName(claims.name);
    if (!resolved) throw new TypeError(`the token's name "${claims.name}" is not a name (letters, digits and . _ : -, up to 64)`);
    if (deps.as !== undefined && deps.as !== "" && normalizeName(deps.as) !== resolved) {
      throw new TypeError(`BATON_AS "${deps.as}" does not match the name in the token ("${resolved}")`);
    }
  } else {
    resolved = normalizeName(deps.as ?? "");
    if (!resolved) throw new TypeError(`"${deps.as ?? ""}" is not a name (letters, digits and . _ : -, up to 64)`);
  }
  const as: string = resolved;
  const client = createClient({
    url: deps.url,
    ...(deps.token ? { token: deps.token } : {}),
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  });
  const random = deps.random ?? randomUUID;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  /** The key of this call: the one the agent gave, or one made for this call. `undefined` if the one given is not a key. */
  function keyOf(args: Record<string, unknown>): string | undefined {
    if (args.key === undefined) return `mcp:${random()}`;
    return validKey(args.key) ? args.key : undefined;
  }

  const answered = (r: ClientResult, format: (a: Answer) => Line): ToolResult => ("unreachable" in r ? unreachable(r.unreachable) : fromLine(format(r.answer), r.answer));

  return {
    /** Who holds the token, the fence, the time left and the queue. Changes nothing. */
    async baton_status(input: unknown): Promise<ToolResult> {
      const args = asObject(input);
      if (!args || !validToken(args.token)) return refuse("token must be a token id");
      return answered(await client.status(args.token), formatStatus);
    },

    /**
     * Take the right to deploy. Continue only if `holding` is true (`received` or `already-holding`, with a fence).
     * With `at` (epoch ms, at most 5 minutes ahead) the call waits until then before it sends.
     */
    async baton_take(input: unknown): Promise<ToolResult> {
      const args = asObject(input);
      if (!args || !validToken(args.token)) return refuse("token must be a token id");
      const key = keyOf(args);
      if (key === undefined) return refuse("key must be 1 to 200 characters of letters, digits and . _ : / = -");

      if (args.at !== undefined) {
        const at = args.at;
        if (typeof at !== "number" || !Number.isSafeInteger(at)) return refuse("at must be a whole number (epoch ms)");
        if (at - now() > MAX_AT_AHEAD_MS) return refuse("at is more than 5 minutes ahead");
        // A sleep can end a little early, so look at the clock again. The bound only keeps a broken clock from looping forever.
        for (let i = 0; i < 100 && now() < at; i++) await sleep(at - now());
      }

      const r = await client.take(args.token, as, key);
      if ("unreachable" in r) return unreachable(r.unreachable);
      const line = formatTake(r.answer, as);
      const result = fromLine(line, r.answer, { holding: line.code === 0 });
      if (r.answer.result === "queued") {
        // Say who holds it, so that the agent can tell the user.
        const s = await client.status(args.token);
        if (!("unreachable" in s) && s.answer.result === "status") {
          result.structured.holder = s.answer.holder;
          result.structured.state = s.answer.state;
          result.text = `${line.text}, held by ${s.answer.holder}`;
        }
      }
      return result;
    },

    /** The holder names the next holder. */
    async baton_pass(input: unknown): Promise<ToolResult> {
      const args = asObject(input);
      if (!args || !validToken(args.token)) return refuse("token must be a token id");
      const to = normalizeName(args.to);
      if (!to) return refuse("to must be the name of the next holder");
      const key = keyOf(args);
      if (key === undefined) return refuse("key must be 1 to 200 characters of letters, digits and . _ : / = -");
      return answered(await client.pass(args.token, as, to, key), formatPass);
    },

    /** The holder lets go, naming nobody: to the head of the queue, or released for the next take. */
    async baton_release(input: unknown): Promise<ToolResult> {
      const args = asObject(input);
      if (!args || !validToken(args.token)) return refuse("token must be a token id");
      const key = keyOf(args);
      if (key === undefined) return refuse("key must be 1 to 200 characters of letters, digits and . _ : / = -");
      return answered(await client.pass(args.token, as, undefined, key), formatPass);
    },
  };
}

export type Tools = ReturnType<typeof createTools>;
