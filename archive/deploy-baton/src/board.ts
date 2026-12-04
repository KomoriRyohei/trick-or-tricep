/**
 * The read-only board at /baton: what the page makes of one answer of `/baton/api/status`, and when it may ask again.
 * Pure, with no import and no DOM, so that the same file runs in the tests and in the browser (the hosts send it with the
 * types stripped, as `/board/board.js`). The time comes in as an argument: `ageMs` is how long ago the answer was read.
 */

/** The page asks again this often while it is seen and used. Bone Classic's page follows the same idea with its own rule (apps/bone-classic/src/shared/poll.ts). */
export const POLL_MS = 10_000;

/** The labelled demo target of the public site (requirement 18). Here because this file has no import and the page, `api.ts` and `demo-loop.ts` all need it. */
export const DEMO_TOKEN = "demo:loop";
/** The three simulated callers of the demo target, in the order the loop starts with them. */
export const DEMO_CALLERS = ["ana", "ci:web", "kiro-agent"] as const;
const DEMO_LABELS = new Map<string, string>([
  ["ana", "ana (a person)"],
  ["ci:web", "ci:web (a CI job)"],
  ["kiro-agent", "kiro-agent (an agent, via MCP)"],
]);

/** A demo caller's name with what it plays; any other name as it is. */
export const demoLabel = (name: string): string => DEMO_LABELS.get(name) ?? name;
/** After this long without a touch the page stops asking. */
export const IDLE_MS = 10 * 60_000;

export interface PollState {
  /** When the page last read the status. */
  lastRefreshAt: number;
  /** When the visitor last touched the page. */
  lastInteractionAt: number;
  visible: boolean;
}

/** True when a poll may go out now: the tab is seen, the visitor was here within IDLE_MS, and POLL_MS has passed. */
export function pollDue(s: PollState, now: number): boolean {
  if (!s.visible) return false;
  if (now - s.lastInteractionAt >= IDLE_MS) return false;
  return now - s.lastRefreshAt >= POLL_MS;
}

/**
 * - `held`: someone holds it (see `expired`).
 * - `delivered`: handed to a named caller who has not taken it yet.
 * - `free`: nobody holds it. A token that does not exist yet is free too, not an error (`{ result: "free" }` with `board=1`, or `no-such-token`).
 * - `invalid`: the token is not a token id.
 * - `unreadable`: the answer is not one this page knows.
 */
export type BoardKind = "held" | "delivered" | "free" | "invalid" | "unreadable";

/** The kinds of caller a team token can name. Words, not icons. */
export type CallerKindName = "person" | "ci" | "agent";
const KIND_WORDS: Readonly<Record<CallerKindName, string>> = { person: "a person", ci: "a CI job", agent: "an agent" };

/** `a person`, `a CI job`, `an agent`. */
export const kindLabel = (kind: CallerKindName): string => KIND_WORDS[kind];

/** A name with the kind of caller it is, when the server said (a team token was used): `ana (a person)`. Otherwise the name as it is. */
export function withKind(name: string, kinds: Readonly<Record<string, CallerKindName>>): string {
  const kind = kinds[name];
  return kind === undefined ? name : `${name} (${kindLabel(kind)})`;
}

export interface BoardView {
  kind: BoardKind;
  /** The team of a status read with a team token (the server says it), else null. */
  team: string | null;
  /** The kind of caller for the names the server knows it for. Empty without a team token. */
  kinds: Record<string, CallerKindName>;
  /** When the server refused the token (401 or 403): the error and its reason, in one line. Otherwise null. */
  denied: string | null;
  /** The holder of a held or delivered token. For a free token, the one who let go, if there was one. Otherwise null. */
  holder: string | null;
  /** The fencing number, or null when the token does not exist. */
  fence: number | null;
  /** Time since the holder became the holder, now. 0 for a free token. */
  heldMs: number;
  /** Time left on the hold (held) or the delivery lease (delivered), now. 0 for a free token. */
  leftMs: number;
  /** leftMs as a share of the whole hold, 0 to 1: the length of the ink line. 0 for a free token. */
  fraction: number;
  /** True when the hold or the lease has run out: the next take receives the right. */
  expired: boolean;
  queue: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

const empty = (kind: BoardKind): BoardView => ({ kind, team: null, kinds: {}, denied: null, holder: null, fence: null, heldMs: 0, leftMs: 0, fraction: 0, expired: false, queue: [] });

/** The `team` and `kinds` of an answer, only if they have the expected shape. */
function teamOf(answer: Record<string, unknown>): { team: string | null; kinds: Record<string, CallerKindName> } {
  const team = typeof answer.team === "string" && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(answer.team) ? answer.team : null;
  // No prototype: a name such as "constructor" must not find anything that is not a kind.
  const kinds: Record<string, CallerKindName> = Object.create(null);
  if (team !== null && isRecord(answer.kinds)) {
    for (const [name, kind] of Object.entries(answer.kinds)) {
      if (kind === "person" || kind === "ci" || kind === "agent") kinds[name] = kind;
    }
  }
  return { team, kinds };
}

/**
 * One answer of `/baton/api/status` (any status code, parsed JSON, or anything at all) as what the board shows.
 * Never throws. `ageMs` is the time since the answer was read, so that the board keeps counting between two reads.
 */
export function boardView(answer: unknown, ageMs: number): BoardView {
  const age = isCount(ageMs) ? ageMs : 0;
  if (!isRecord(answer)) return empty("unreadable");
  // The server did not accept the team token (401) or the request (403): said in one line, never shown as a board.
  if (answer.error === "unauthorized" || answer.error === "forbidden" || answer.error === "as-mismatch") {
    const reason = typeof answer.reason === "string" ? ` (${answer.reason.slice(0, 80)})` : "";
    return { ...empty("unreadable"), denied: `${answer.error}${reason}` };
  }
  if (answer.error === "no-such-token") return empty("free");
  // The answer to `board=1` for a token that does not exist yet: 200, so that the browser logs no failed request.
  if (answer.result === "free") return { ...empty("free"), ...teamOf(answer) };
  if (answer.error === "bad-input") return empty("invalid");
  if (answer.result !== "status") return empty("unreadable");

  const { holder, state, fence, heldForMs, leftMs, queue } = answer;
  if (typeof holder !== "string" || !isCount(fence) || !isCount(heldForMs) || !isCount(leftMs)) return empty("unreadable");
  if (state !== "held" && state !== "delivered" && state !== "released") return empty("unreadable");
  const waiting = Array.isArray(queue) ? queue.filter((q): q is string => typeof q === "string") : [];

  // Let go with nobody waiting: any caller who takes it receives it. The fence stays, and so does the name of the one who let go.
  const who = teamOf(answer);
  if (state === "released") return { ...empty("free"), ...who, holder, fence, queue: waiting };

  const left = Math.max(0, leftMs - age);
  const whole = heldForMs + leftMs;
  return {
    ...who,
    denied: null,
    kind: state,
    holder,
    fence,
    heldMs: heldForMs + age,
    leftMs: left,
    fraction: whole > 0 ? Math.min(1, left / whole) : 0,
    expired: answer.expired === true || left === 0,
    queue: waiting,
  };
}

/** A span of time for people: "2 h 5 min", "4 min 12 s", "9 s". Anything that is not a time counts as 0. */
export function spanText(ms: number): string {
  const total = isCount(ms) ? Math.floor(ms / 1000) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}
