// Break-it check (task 3.5). The code was broken one way at a time, and the tests were run after each change.
// Result: 6 of 7 detected at first. The seventh led to new tests (see the last line).
//
//   Detected (the property named is the one each break was aimed at):
//   - the take that created the token is not recognized when it is sent again   (Property 2)
//   - the kit's default maxRetries (5) instead of 64                              (Property 1)
//   - the hold limit off by 1 ms                                                  (Property 4)
//   - no delivery lease                                                           (Property 4)
//   - a pass handed to the wrong name                                             (Properties 3 and 5)
//   - a random part added to the derived key                                      (Property 6, test/key.pbt.test.ts)
//   NOT detected at first:
//   - deriveKey leaves the caller's name out of the hash (only the token is hashed): all 43 tests passed, so two
//     jobs of one GitHub run could have shared a key. The key tests drew every field at random and rarely changed
//     just one. Property 6 now also has tests that change only the caller, only the token, or only the command
//     (test/key.pbt.test.ts). Run against the mutation afterwards: detected.
import { memoryStore, type BatonStore } from "@one-baton/kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBaton, type PassAnswer, type StatusAnswer, type TakeAnswer } from "../src/baton.ts";

const numRuns = Number(process.env.PBT_RUNS ?? 200);
const T0 = 1_700_000_000_000;
const TOKEN = "deploy:web";
// The two limits of the spec, written out here on purpose and not imported from the code under test.
const MAX = 30 * 60_000;
const LEASE = 10 * 60_000;

function world() {
  const store = memoryStore();
  const clock = { now: T0 };
  // The hold time is a setting (default 10 minutes). These properties run with 30 minutes, so that it differs from the lease.
  const baton = createBaton({ now: () => clock.now, store, holdMs: MAX });
  return { store, clock, baton };
}

/** Everything that is stored for the token: the state, the queue, and every hop. */
async function snapshot(store: BatonStore) {
  return { loaded: await store.load(TOKEN), hops: await store.hops(TOKEN) };
}

const accepted = (a: TakeAnswer | PassAnswer): boolean => "result" in a;

/** The spec as a few plain fields, with none of the kit's machinery. */
const norm = (raw: string): string | null => {
  const s = raw.replace(/^@/, "").toLowerCase();
  return /^[a-z0-9][a-z0-9._:-]{0,63}$/.test(s) ? s : null;
};

class Model {
  exists = false;
  holder = "";
  state: "held" | "delivered" | "released" = "held";
  since = 0;
  deadline = 0;
  version = 0;
  queue: string[] = [];

  private handover(to: string, now: number, state: "held" | "delivered") {
    this.holder = to;
    this.state = state;
    this.since = now;
    this.deadline = now + LEASE;
    this.version += 1;
    this.queue = this.queue.filter((x) => x !== to);
  }

  /** What the kit recorded under the key of the last take: what a resend is judged from. */
  lastRecorded: "received" | "already-holding" | "queued" | undefined;

  /** A held token whose hold time has passed: its holder no longer holds the right (Requirement 17.2). */
  expired(now: number): boolean {
    return this.exists && this.state === "held" && now - this.since >= MAX;
  }

  /** The caller is the holder now, in the state "held", and the hold has not expired: the only case that is given a fence. */
  holds(who: string, now: number): boolean {
    return this.exists && this.holder === who && this.state === "held" && !this.expired(now);
  }

  /** A recorded `received` or `already-holding`, judged against the token as it is now. */
  judge(result: "received" | "already-holding", who: string, now: number): TakeAnswer {
    return this.holds(who, now)
      ? { result, fence: this.version }
      : { result: "lost", holder: this.holder, state: this.state, ...(this.expired(now) ? { expired: true as const } : {}) };
  }

  take(now: number, rawWho: string): TakeAnswer {
    this.lastRecorded = undefined;
    const who = norm(rawWho);
    if (!who) return { error: "bad-input" };
    if (!this.exists) {
      this.exists = true;
      this.holder = who;
      this.state = "held";
      this.since = now;
      this.lastRecorded = "received";
      return { result: "received", fence: 0 };
    }
    if (who === this.holder) {
      if (this.state === "delivered") {
        this.state = "held";
        this.since = now;
        this.lastRecorded = "received";
        return this.judge("received", who, now);
      }
      // `already-holding` for a held token, and for a released one too: the kit has no other word. The releaser is then `lost`,
      // and so is a holder whose hold has expired.
      this.lastRecorded = "already-holding";
      return this.judge("already-holding", who, now);
    }
    const leaseUp = this.state === "delivered" && now >= this.deadline;
    // An expired hold goes to the head of the queue, or to the first caller when nobody is queued (Requirements 3.1 and 1.7).
    const holdUp = this.expired(now) && (this.queue.length === 0 || this.queue[0] === who);
    // A released token has no limit to wait for: the first caller other than the releaser takes it.
    const releasedUp = this.state === "released";
    if (leaseUp || holdUp || releasedUp) {
      this.handover(who, now, "held");
      this.lastRecorded = "received";
      return { result: "received", fence: this.version };
    }
    this.lastRecorded = "queued";
    const i = this.queue.indexOf(who);
    if (i >= 0) return { result: "queued", position: i + 1 };
    this.queue.push(who);
    return { result: "queued", position: this.queue.length };
  }

  pass(now: number, rawFrom: string, rawTo: string): PassAnswer {
    const from = norm(rawFrom);
    const to = norm(rawTo);
    if (!from || !to) return { error: "bad-input" };
    if (!this.exists) return { error: "no-such-token" };
    if (from !== this.holder || this.expired(now)) return { error: "not-holder" };
    if (to === from) return { error: "self-pass" };
    this.handover(to, now, "delivered");
    return { result: "handed", to, version: this.version };
  }

  /** A pass without a name: to the head of the queue, or let go. */
  release(now: number, rawFrom: string): PassAnswer {
    const from = norm(rawFrom);
    if (!from) return { error: "bad-input" };
    if (!this.exists) return { error: "no-such-token" };
    if (from !== this.holder || this.expired(now)) return { error: "not-holder" };
    const head = this.queue[0];
    if (head !== undefined) {
      this.handover(head, now, "delivered");
      return { result: "handed", to: head, version: this.version };
    }
    this.state = "released";
    return { result: "released" };
  }

  status(now: number): StatusAnswer {
    if (!this.exists) return { error: "no-such-token" };
    const left = this.state === "held" ? this.since + MAX - now : this.state === "delivered" ? this.deadline - now : 0;
    return {
      result: "status",
      holder: this.holder,
      state: this.state,
      version: this.version,
      fence: this.version,
      expired: this.expired(now),
      heldForMs: now - this.since,
      leftMs: Math.max(0, left),
      queue: [...this.queue],
    };
  }
}

// ---- generators ------------------------------------------------------------------------------

const PEOPLE = ["alice", "bob", "carol", "dave", "erin"];
/** The same person spelled in different ways: `Bob`, `@bob`, `@BOB`. */
const goodName = fc.tuple(fc.integer({ min: 0, max: PEOPLE.length - 1 }), fc.integer({ min: 0, max: 3 })).map(([i, v]) => {
  const n = PEOPLE[i]!;
  return v === 0 ? n : v === 1 ? `@${n}` : v === 2 ? n.toUpperCase() : `@${n.toUpperCase()}`;
});
const badName = fc.constantFrom("", "@", "a b", "-x", "@@x", "a/b", "x".repeat(65));
const name = (badShare: number) => fc.oneof({ weight: 100 - badShare, arbitrary: goodName }, { weight: badShare, arbitrary: badName });
const tick = fc.oneof(
  fc.constantFrom(0, 1, LEASE - 1, LEASE, LEASE + 1, MAX - 1, MAX, MAX + 1),
  fc.integer({ min: 0, max: 2_400_000 }),
);

type Op =
  | { t: "take"; who: string }
  | { t: "pass"; from: string; to: string }
  | { t: "release"; from: string }
  | { t: "tick"; ms: number }
  | { t: "resend"; i: number }
  | { t: "badtoken"; token: string };

interface Mix {
  take: number;
  pass: number;
  tick: number;
  release?: number;
  resend?: number;
  badName?: number;
  badToken?: number;
}
const ops = (mix: Mix): fc.Arbitrary<Op[]> => {
  const bad = mix.badName ?? 0;
  const parts: { weight: number; arbitrary: fc.Arbitrary<Op> }[] = [
    { weight: mix.take, arbitrary: fc.record({ t: fc.constant("take" as const), who: name(bad) }) },
    { weight: mix.pass, arbitrary: fc.record({ t: fc.constant("pass" as const), from: name(bad), to: name(bad) }) },
    { weight: mix.tick, arbitrary: fc.record({ t: fc.constant("tick" as const), ms: tick }) },
  ];
  if (mix.release) parts.push({ weight: mix.release, arbitrary: fc.record({ t: fc.constant("release" as const), from: name(bad) }) });
  if (mix.resend) parts.push({ weight: mix.resend, arbitrary: fc.record({ t: fc.constant("resend" as const), i: fc.nat(1000) }) });
  if (mix.badToken) parts.push({ weight: mix.badToken, arbitrary: fc.record({ t: fc.constant("badtoken" as const), token: fc.constantFrom("", "a b", "x".repeat(201)) }) });
  return fc.array(fc.oneof(...parts), { maxLength: 40 });
};

// ---- the one engine: run a sequence against the core and against the model -----------------------

interface Sent {
  run: () => Promise<TakeAnswer | PassAnswer>;
  answer: TakeAnswer | PassAnswer;
  /** For a take: who, and what the kit recorded under its key. */
  who?: string;
  recorded?: "received" | "already-holding" | "queued";
}

/**
 * Property 2, with the one exception of Requirement 5.2: a resend gets the first answer, except that a recorded `received`
 * or `already-holding` is judged against the token as it is now (it carries the current fence, or it is `lost`).
 */
function expectedResend(sent: Sent, m: Model, now: number): TakeAnswer | PassAnswer {
  if (sent.recorded === "received" || sent.recorded === "already-holding") return m.judge(sent.recorded, sent.who!, now);
  return sent.answer;
}

async function play(sequence: Op[]) {
  const { store, clock, baton } = world();
  const m = new Model();
  const sent: Sent[] = [];

  for (const [n, op] of sequence.entries()) {
    const key = `k${n}`;
    const before = await snapshot(store);

    if (op.t === "tick") {
      clock.now += op.ms;
    } else if (op.t === "take" || op.t === "pass" || op.t === "release") {
      const run: () => Promise<TakeAnswer | PassAnswer> =
        op.t === "take"
          ? () => baton.take(TOKEN, op.who, key)
          : op.t === "pass"
            ? () => baton.pass(TOKEN, op.from, op.to, key)
            : () => baton.pass(TOKEN, op.from, undefined, key);
      const got = await run();
      const want = op.t === "take" ? m.take(clock.now, op.who) : op.t === "pass" ? m.pass(clock.now, op.from, op.to) : m.release(clock.now, op.from);
      expect(got).toEqual(want);
      if (accepted(got)) {
        if (op.t === "take") {
          // `recorded` is set by the model's take: what the kit recorded under this key.
          sent.push({ run, answer: got, who: norm(op.who)!, ...(m.lastRecorded ? { recorded: m.lastRecorded } : {}) });
        } else sent.push({ run, answer: got });
      } else {
        // Property 5: a refused request changes nothing, and leaves no record that could block a later valid use of the key.
        expect(await snapshot(store)).toEqual(before);
        expect(await store.getIdempotency(TOKEN, key)).toBeNull();
      }
    } else if (op.t === "badtoken") {
      expect(await baton.take(op.token, "alice", key)).toEqual({ error: "bad-input" });
      expect(await baton.pass(op.token, "alice", "bob", key)).toEqual({ error: "bad-input" });
      expect(await baton.status(op.token)).toEqual({ error: "bad-input" });
      expect(await snapshot(store)).toEqual(before);
    } else {
      // Property 2: the same request with the same key gives the first answer and changes nothing.
      const pool = sent;
      if (pool.length > 0) {
        const again = pool[op.i % pool.length]!;
        expect(await again.run()).toEqual(expectedResend(again, m, clock.now));
        expect(await snapshot(store)).toEqual(before);
      }
    }

    // Property 3: one holder, never queued, no gap in the versions, and the model agrees.
    const status = await baton.status(TOKEN);
    expect(status).toEqual(m.status(clock.now));
    const after = await snapshot(store);
    if ("result" in status) {
      expect(norm(status.holder)).toBe(status.holder);
      expect(status.queue).not.toContain(status.holder);
      expect(new Set(status.queue).size).toBe(status.queue.length);
      expect(after.hops.map((h) => h.version)).toEqual(after.hops.map((_, i) => i));
      expect(status.version).toBe(after.hops.length - 1);
      expect(after.hops.at(-1)!.to).toBe(status.holder);
    } else {
      expect(after.loaded).toBeNull();
    }
  }
}

describe("deploy baton: the core", () => {
  it("Property 1: callers arriving together, one wins and the rest are queued in distinct places", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.integer({ min: 0, max: 99 }), { minLength: 2, maxLength: 20 }), async (ids) => {
        const { baton } = world();
        const names = ids.map((i) => `n${i}`);
        const answers = await Promise.all(names.map((n) => baton.take(TOKEN, n, `key-${n}`)));

        const winners: string[] = [];
        const queued: { who: string; position: number }[] = [];
        for (const [i, a] of answers.entries()) {
          const who = names[i]!;
          if ("result" in a && a.result === "received") winners.push(who);
          else if ("result" in a && a.result === "queued") queued.push({ who, position: a.position });
          else throw new Error(`unexpected answer for ${who}: ${JSON.stringify(a)}`);
        }
        expect(winners).toHaveLength(1);
        expect(queued.map((q) => q.position).sort((a, b) => a - b)).toEqual(names.slice(1).map((_, i) => i + 1));

        const status = await baton.status(TOKEN);
        if (!("result" in status)) throw new Error("no status");
        expect(status.holder).toBe(winners[0]);
        expect(status.state).toBe("held");
        expect(status.queue).toEqual(queued.sort((a, b) => a.position - b.position).map((q) => q.who));
      }),
      { numRuns },
    );
  });

  it("Property 2: a resend gives the same answer and changes nothing", async () => {
    await fc.assert(fc.asyncProperty(ops({ take: 5, pass: 3, release: 2, tick: 3, resend: 5 }), play), { numRuns });
  });

  it("Property 2: a key reused for a different request is refused and changes nothing", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.constantFrom(...PEOPLE), { minLength: 4, maxLength: 4 }), async ([a, b, c, d]) => {
        const { store, baton } = world();
        await baton.take(TOKEN, a!, "k-create");
        expect(await baton.take(TOKEN, b!, "shared")).toEqual({ result: "queued", position: 1 });
        const before = await snapshot(store);
        expect(await baton.take(TOKEN, c!, "shared")).toEqual({ error: "key-reused" });
        expect(await snapshot(store)).toEqual(before);

        expect(await baton.pass(TOKEN, a!, b!, "pass-key")).toMatchObject({ result: "handed" });
        const mid = await snapshot(store);
        expect(await baton.pass(TOKEN, b!, d!, "pass-key")).toEqual({ error: "key-reused" });
        expect(await snapshot(store)).toEqual(mid);
      }),
      { numRuns },
    );
  });

  it("Property 2: the same key on another token is another request", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...PEOPLE), async (who) => {
        const { baton } = world();
        expect(await baton.take("deploy:a", who, "same")).toEqual({ result: "received", fence: 0 });
        expect(await baton.take("deploy:b", who, "same")).toEqual({ result: "received", fence: 0 });
      }),
      { numRuns },
    );
  });

  it("Property 3: always one holder, and the holder is never queued", async () => {
    await fc.assert(fc.asyncProperty(ops({ take: 5, pass: 4, release: 3, tick: 3 }), play), { numRuns });
  });

  it("Property 4: an unexpired or expired hold, exactly at the limit", async () => {
    const elapsed = fc.oneof(fc.constantFrom(0, 1, MAX - 1, MAX, MAX + 1, 2 * MAX), fc.integer({ min: 0, max: 3_600_000 }));
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.integer({ min: 0, max: 5 }), { maxLength: 5 }),
        fc.integer({ min: 0, max: 8 }),
        elapsed,
        async (waiterIds, callerId, e) => {
          const { baton, clock } = world();
          const waiters = waiterIds.map((i) => `p${i}`);
          const caller = callerId === 8 ? "owner" : `p${callerId}`;
          await baton.take(TOKEN, "owner", "create");
          for (const [i, w] of waiters.entries()) expect(await baton.take(TOKEN, w, `q-${w}`)).toEqual({ result: "queued", position: i + 1 });

          clock.now += e;
          // Time alone moves nobody.
          const idle = await baton.status(TOKEN);
          expect(idle).toMatchObject({ holder: "owner", state: "held", version: 0, queue: waiters, leftMs: Math.max(0, MAX - e) });

          const got = await baton.take(TOKEN, caller, "the-take");
          const after = await baton.status(TOKEN);
          if (caller === "owner") {
            // Before the limit the owner holds it. At the limit the hold is expired, and the owner is told so.
            expect(got).toEqual(e >= MAX ? { result: "lost", holder: "owner", state: "held", expired: true } : { result: "already-holding", fence: 0 });
          } else if (e >= MAX && (waiters.length === 0 || caller === waiters[0])) {
            expect(got).toEqual({ result: "received", fence: 1 });
            expect(after).toMatchObject({ holder: caller, state: "held", version: 1, queue: waiters.slice(1) });
            return;
          } else {
            const at = waiters.indexOf(caller);
            expect(got).toEqual({ result: "queued", position: at >= 0 ? at + 1 : waiters.length + 1 });
          }
          // Nobody else received it.
          expect(after).toMatchObject({ holder: "owner", state: "held", version: 0 });
        },
      ),
      { numRuns },
    );
  });

  it("Property 4: after the hold limit with an empty queue, the first newcomer receives at once (Requirement 1.7)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 1_000_000 }), async (extra) => {
        const { baton, clock } = world();
        await baton.take(TOKEN, "owner", "create");
        clock.now += MAX + extra;
        expect(await baton.take(TOKEN, "newcomer", "first")).toEqual({ result: "received", fence: 1 });
        expect(await baton.status(TOKEN)).toMatchObject({ holder: "newcomer", state: "held", version: 1, queue: [], expired: false });
        // The one who has the right now is the only one who can say so.
        expect(await baton.take(TOKEN, "owner", "late")).toEqual({ result: "queued", position: 1 });
      }),
      { numRuns },
    );
  });

  it("Property 4: a delivery is taken by anyone after the lease, and before it only by the named holder", async () => {
    const elapsed = fc.oneof(fc.constantFrom(0, 1, LEASE - 1, LEASE, LEASE + 1, MAX), fc.integer({ min: 0, max: 1_800_000 }));
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.integer({ min: 0, max: 5 }), { maxLength: 5 }),
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 8 }),
        elapsed,
        async (waiterIds, namedId, callerId, e) => {
          const { baton, clock } = world();
          const waiters = waiterIds.map((i) => `p${i}`);
          const named = `p${namedId}`;
          const caller = callerId === 8 ? "owner" : `p${callerId}`;
          await baton.take(TOKEN, "owner", "create");
          for (const w of waiters) await baton.take(TOKEN, w, `q-${w}`);
          expect(await baton.pass(TOKEN, "owner", named, "pass")).toMatchObject({ result: "handed", to: named });
          const rest = waiters.filter((w) => w !== named);

          clock.now += e;
          expect(await baton.status(TOKEN)).toMatchObject({ holder: named, state: "delivered", version: 1, queue: rest, leftMs: Math.max(0, LEASE - e) });

          const got = await baton.take(TOKEN, caller, "the-take");
          if (caller === named) {
            // Confirming is not a handover, and the hold limit now counts from this moment.
            expect(got).toEqual({ result: "received", fence: 1 });
            expect(await baton.status(TOKEN)).toMatchObject({ holder: named, state: "held", version: 1, fence: 1, queue: rest, heldForMs: 0, leftMs: MAX });
            const probe = rest[0] ?? "newcomer";
            clock.now += MAX - 1;
            expect(await baton.take(TOKEN, probe, "early")).toMatchObject({ result: "queued", position: 1 });
            clock.now += 1;
            expect(await baton.take(TOKEN, probe, "on-time")).toEqual({ result: "received", fence: 2 });
          } else if (e >= LEASE) {
            expect(got).toEqual({ result: "received", fence: 2 });
            expect(await baton.status(TOKEN)).toMatchObject({ holder: caller, state: "held", version: 2, queue: rest.filter((w) => w !== caller) });
          } else {
            const at = rest.indexOf(caller);
            expect(got).toEqual({ result: "queued", position: at >= 0 ? at + 1 : rest.length + 1 });
            expect(await baton.status(TOKEN)).toMatchObject({ holder: named, state: "delivered", version: 1 });
          }
        },
      ),
      { numRuns },
    );
  });

  it("Property 7: a release with someone waiting goes to the head of the queue, as a delivery", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.integer({ min: 0, max: 5 }), { minLength: 1, maxLength: 5 }), async (waiterIds) => {
        const { baton, clock } = world();
        const waiters = waiterIds.map((i) => `p${i}`);
        await baton.take(TOKEN, "owner", "create");
        for (const w of waiters) await baton.take(TOKEN, w, `q-${w}`);
        expect(await baton.pass(TOKEN, "owner", undefined, "release")).toEqual({ result: "handed", to: waiters[0], version: 1 });
        expect(await baton.status(TOKEN)).toMatchObject({ holder: waiters[0], state: "delivered", version: 1, queue: waiters.slice(1), leftMs: LEASE });
        // The head confirms it like any named holder, and the hold limit counts from then.
        clock.now += LEASE - 1;
        expect(await baton.take(TOKEN, waiters[0]!, "confirm")).toEqual({ result: "received", fence: 1 });
        expect(await baton.status(TOKEN)).toMatchObject({ holder: waiters[0], state: "held", version: 1, leftMs: MAX });
      }),
      { numRuns },
    );
  });

  it("Property 7: a release with nobody waiting lets go and adds no handover; the releaser keeps the holder's place on record", async () => {
    const elapsed = fc.oneof(fc.constantFrom(0, 1, LEASE, MAX - 1, MAX, MAX + 1, 100 * MAX), fc.integer({ min: 0, max: 3_600_000 }));
    await fc.assert(
      fc.asyncProperty(elapsed, fc.boolean(), async (e, delivered) => {
        const { store, baton, clock } = world();
        await baton.take(TOKEN, "owner", "create");
        if (delivered) {
          // A holder who has not confirmed a delivery may release it too.
          await baton.pass(TOKEN, "owner", "mid", "to-mid");
          expect(await baton.pass(TOKEN, "mid", undefined, "release")).toEqual({ result: "released" });
        } else {
          expect(await baton.pass(TOKEN, "owner", undefined, "release")).toEqual({ result: "released" });
        }
        const holder = delivered ? "mid" : "owner";
        const version = delivered ? 1 : 0;
        clock.now += e;
        // No limit applies to a released token, and time alone moves nobody.
        expect(await baton.status(TOKEN)).toMatchObject({ holder, state: "released", version, queue: [], leftMs: 0 });

        const before = await snapshot(store);
        // The releaser has let go: their own take changes nothing, and a second release changes nothing.
        // (the kit answers `already-holding`; the core tells the releaser the truth: they have let go)
        expect(await baton.take(TOKEN, holder, "again")).toEqual({ result: "lost", holder, state: "released" });
        expect(await baton.pass(TOKEN, holder, undefined, "release-2")).toEqual({ result: "released" });
        expect(await snapshot(store)).toEqual(before);
        // A caller who is not the holder cannot release.
        expect(await baton.pass(TOKEN, "stranger", undefined, "no")).toEqual({ error: "not-holder" });
        expect(await snapshot(store)).toEqual(before);
      }),
      { numRuns },
    );
  });

  it("Property 7: of the callers who take a released token at the same moment, exactly one receives it", async () => {
    const elapsed = fc.constantFrom(0, 1, LEASE, MAX, 10 * MAX);
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.integer({ min: 0, max: 99 }), { minLength: 2, maxLength: 20 }), elapsed, async (ids, e) => {
        const { baton, clock } = world();
        await baton.take(TOKEN, "owner", "create");
        await baton.pass(TOKEN, "owner", undefined, "release");
        clock.now += e;

        const names = ids.map((i) => `n${i}`);
        const answers = await Promise.all(names.map((n) => baton.take(TOKEN, n, `key-${n}`)));
        const winners: string[] = [];
        const queued: { who: string; position: number }[] = [];
        for (const [i, a] of answers.entries()) {
          const who = names[i]!;
          if ("result" in a && a.result === "received") winners.push(who);
          else if ("result" in a && a.result === "queued") queued.push({ who, position: a.position });
          else throw new Error(`unexpected answer for ${who}: ${JSON.stringify(a)}`);
        }
        expect(winners).toHaveLength(1);
        expect(queued.map((q) => q.position).sort((a, b) => a - b)).toEqual(names.slice(1).map((_, i) => i + 1));

        const status = await baton.status(TOKEN);
        if (!("result" in status)) throw new Error("no status");
        expect(status).toMatchObject({ holder: winners[0], state: "held", version: 1 });
        expect(status.queue).toEqual(queued.sort((a, b) => a.position - b.position).map((q) => q.who));
        expect(status.queue).not.toContain(status.holder);
      }),
      { numRuns },
    );
  });

  it("Property 7: a key used for a release and then for a named pass is refused", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...PEOPLE), async (next) => {
        const { store, baton } = world();
        await baton.take(TOKEN, "owner", "create");
        expect(await baton.pass(TOKEN, "owner", undefined, "same-key")).toEqual({ result: "released" });
        const before = await snapshot(store);
        expect(await baton.pass(TOKEN, "owner", next, "same-key")).toEqual({ error: "key-reused" });
        expect(await snapshot(store)).toEqual(before);
        // And the release itself, sent again, still gets its first answer.
        expect(await baton.pass(TOKEN, "owner", undefined, "same-key")).toEqual({ result: "released" });
      }),
      { numRuns },
    );
  });

  it("Property 5: only the holder passes, a pass to oneself is refused, and a refusal changes nothing", async () => {
    await fc.assert(fc.asyncProperty(ops({ take: 3, pass: 6, release: 3, tick: 2, badName: 20, badToken: 1 }), play), { numRuns });
  });
});
