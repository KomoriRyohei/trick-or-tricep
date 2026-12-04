/**
 * The lines that the CLI prints and that the MCP tools return, in one place, so that a human and an agent are told the same
 * thing in the same words. Pure, with no import: an answer of the server goes in, a line and an exit code come out.
 */

export type Answer = Record<string, unknown>;

export interface Line {
  text: string;
  /** 0: the caller got what it asked for. 1: it did not (queued, lost, refused, stale). 2: the answer was not understood. */
  code: number;
  /** Where the CLI prints it. */
  stream: "out" | "err";
}

const out = (text: string, code = 0): Line => ({ text, code, stream: "out" });
const err = (text: string, code = 1): Line => ({ text, code, stream: "err" });

const minutes = (ms: number): string => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}m ${s % 60}s`;
};

/** An `{ error }` answer, which is the same for every command. `undefined` if it is not one. */
function refusal(a: Answer): Line | undefined {
  if (typeof a.error !== "string") return undefined;
  if (a.error === "bad-request") return err("the server did not accept the request", 2);
  // Team tokens (Requirement 21.3): say why the token or the name was not accepted.
  if ((a.error === "unauthorized" || a.error === "forbidden" || a.error === "as-mismatch") && typeof a.reason === "string") {
    return err(`refused: ${a.error} (${a.reason})`);
  }
  return err(`refused: ${a.error}`);
}

/** `who` is the caller, so that a releaser can be told they let go. */
export function formatTake(a: Answer, who: string): Line {
  const r = refusal(a);
  if (r) return r;
  if ((a.result === "received" || a.result === "already-holding") && typeof a.fence === "number") {
    return out(`${a.result === "received" ? "received" : "already holding"} (fence ${a.fence})`);
  }
  if (a.result === "queued") return out(`queued (${a.position})`, 1);
  if (a.result === "lost") {
    if (a.expired === true) return err(`lost: hold of ${a.holder} expired`);
    if (a.holder === who && a.state === "released") return err("lost: you released it");
    return err(`lost: held by ${a.holder}${a.state === "delivered" ? " (not confirmed yet)" : ""}`);
  }
  return err("unexpected answer", 2);
}

export function formatPass(a: Answer): Line {
  const r = refusal(a);
  if (r) return r;
  if (a.result === "handed") return out(`passed to ${a.to}`);
  if (a.result === "released") return out("released");
  return err("unexpected answer", 2);
}

export function formatStatus(a: Answer): Line {
  if (a.error === "no-such-token") return err("no such token");
  const r = refusal(a);
  if (r) return r;
  if (a.result !== "status") return err("unexpected answer", 2);
  const queue = Array.isArray(a.queue) ? (a.queue as string[]) : [];
  return out(
    [
      `holder: ${a.holder} (${a.state}${a.expired === true ? ", expired" : ""})`,
      `fence: ${a.fence}`,
      `held for: ${minutes(a.heldForMs as number)}`,
      `left: ${minutes(a.leftMs as number)}`,
      `queue: ${queue.length ? queue.join(", ") : "empty"}`,
    ].join("\n"),
  );
}

export function formatCheck(a: Answer): Line {
  if (a.error === "no-such-token") return err("no such token");
  const r = refusal(a);
  if (r) return r;
  if (a.result === "current") return out(`current (fence ${a.fence})`);
  if (a.result === "stale") {
    if (a.expired === true) return err(`stale: hold of ${a.holder} expired, fence ${a.fence}`);
    return a.state === "held" ? err(`stale: held by ${a.holder}, fence ${a.fence}`) : err(`stale: ${a.state}, holder ${a.holder}, fence ${a.fence}`);
  }
  return err("unexpected answer", 2);
}
