/** A random id per browser or CLI. Never a real name or an email address. */
export type ParticipantId = string;

/** Where a participant is, to the city at most. `lat` and `lon` are stored with one decimal (about 10 km). */
export interface Place {
  country: string;
  city?: string;
  lat?: number;
  lon?: number;
}

/**
 * `held`: the holder has it. `released`: the holder let go and nobody has taken it yet
 * (the holder is still the holder). `delivered`: assigned to the holder, who has not seen it yet.
 */
export type Status = "held" | "released" | "delivered";

export interface TokenState<P = unknown> {
  tokenId: string;
  /** Number of handovers so far. Equals the version of the last hop. */
  version: number;
  /** Bumped by every committed write, handover or not. This is what writes are conditioned on. */
  rev: number;
  /** Always exactly one participant (INV-1). */
  holder: ParticipantId;
  holderPlace: Place | null;
  status: Status;
  /** When the current holder became the holder (ms). */
  since: number;
  /** Only while `delivered` and a delivery lease is configured. */
  deliveryDeadline: number | null;
  /** Owned by the app. The kit never looks inside. */
  payload: P;
  createdAt: number;
}

export interface Waiter {
  participant: ParticipantId;
  place: Place | null;
  enqueuedAt: number;
  /** Do not hand the token to this waiter before this time. */
  notBefore: number | null;
  /** The `rev` of the write that enqueued this waiter. Unique and increasing, so it orders the queue. */
  seq: number;
}

/** One handover. Appended, never rewritten or deleted. */
export interface Hop {
  version: number;
  from: ParticipantId | null;
  to: ParticipantId;
  fromPlace: Place | null;
  toPlace: Place | null;
  at: number;
  km: number;
}

export type Command =
  | { kind: "claim"; participant: ParticipantId; place: Place | null; idempotencyKey: string; notBefore?: number | null }
  | { kind: "pass"; from: ParticipantId; to?: ParticipantId; idempotencyKey: string }
  | { kind: "pick"; participant: ParticipantId; place: Place | null; index: number; expectVersion: number; idempotencyKey: string; appReads?: string[] }
  | { kind: "arrange"; from: ParticipantId; payload: unknown; idempotencyKey: string; appWrites?: AppWrite[] };

export type ErrorCode =
  | "NOT_HOLDER"
  | "SELF_PASS"
  | "CONTENDED"
  | "IDEMPOTENCY_MISMATCH"
  | "WRONG_POLICY"
  | "RULE_REJECTED"
  | "NOT_BEFORE"
  | "INVALID_INPUT"
  | "NO_TOKEN";

export type Outcome =
  | { result: "received"; hop: Hop | null }
  | { result: "queued"; position: number }
  | { result: "already-holding" }
  | { result: "handed"; hop: Hop }
  | { result: "waiting" }
  | { result: "picked"; handover: boolean; drawn: unknown; hop: Hop | null }
  | { result: "arranged" }
  | { error: ErrorCode };

/** An app's own record, written in the same transaction as the token. */
export interface AppItem {
  rev: number;
  value: unknown;
}

/** A conditional write to an app record. `expectRev: null` means the record must not exist yet. */
export type AppWrite =
  | { key: string; expectRev: number | null; value: unknown }
  | { key: string; expectRev: number; delete: true };

export interface PickContext {
  participant: ParticipantId;
  now: number;
  /** The app records named in the command's `appReads`, as read before deciding. */
  app: Readonly<Record<string, AppItem | null>>;
}

/**
 * The app's rule for `policy: "pick"`. Must be pure: it is called inside `decide`, possibly several times.
 * Throwing means "this pick is not allowed", and nothing is written.
 */
export interface PickRule<P = unknown> {
  pick(payload: P, index: number, ctx: PickContext): { handover: boolean; payload: P; drawn: unknown; appWrites?: AppWrite[] };
}

export interface KitConfig<P = unknown> {
  /** `queue`: to the head of the queue. `directed`: to a named participant. `pick`: decided by what is drawn from the payload. */
  policy: "queue" | "directed" | "pick";
  /** After this long in `held`, the head of the queue may take the token on their next claim. */
  maxHold?: number | null;
  /** After this long in `delivered`, anyone who claims takes the token. */
  deliveryLease?: number | null;
  /** How many times one operation re-reads and decides again after a write conflict. Default 5. */
  maxRetries?: number;
  rule?: PickRule<P>;
}

/** Everything one operation writes. A store commits all of it or none of it. */
export interface WritePlan<P = unknown> {
  /**
   * Condition: the token's `rev` is still this. Null only when `next` is null: an answer that changes nothing
   * was right at the moment it was read, so it is recorded without racing against other writers.
   */
  expectRev: number | null;
  /** The new state, or null when nothing about the token changes and only the idempotency record is written. */
  next: TokenState<P> | null;
  /** Condition: no hop with this version exists yet. */
  appendHop: Hop | null;
  /** Condition: still in the queue. */
  dequeue: Waiter | null;
  /** Condition: not in the queue yet. */
  enqueue: Waiter | null;
  /** Conditional writes to app records, in the same transaction. */
  appWrites: AppWrite[];
  /** Condition only: app records the rule read but did not write must still be as they were read. */
  appChecks: { key: string; expectRev: number | null }[];
  /** Condition: this key has not been recorded yet. */
  idempotency: { key: string; requestHash: string; outcome: Outcome };
}

export type Decision<P = unknown> = { outcome: Outcome; write: Omit<WritePlan<P>, "idempotency"> | null };
