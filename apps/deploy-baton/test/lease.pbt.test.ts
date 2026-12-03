import { memoryStore } from "@one-baton/kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBaton, type StatusAnswer, type TakeAnswer } from "../src/baton.ts";
import { acceptFence } from "../src/fence.ts";

/**
 * Property 11: the lease (Requirement 17). The hold time is set here (1 minute) and written out, not read from the code under test.
 * Time moves only by moving the clock, past the hold time and back and forth over it.
 */

const numRuns = Number(process.env.PBT_RUNS ?? 200);
const T0 = 1_700_000_000_000;
const TOKEN = "deploy:web";
const HOLD = 60_000;
const PEOPLE = ["alice", "bob", "carol", "dave", "erin"];

const person = fc.constantFrom(...PEOPLE);
const tick = fc.oneof(fc.constantFrom(0, 1, HOLD - 1, HOLD, HOLD + 1), fc.integer({ min: 0, max: 3 * HOLD }));

type Op =
  | { t: "take"; who: string }
  | { t: "pass"; from: string; to: string }
  | { t: "release"; from: string }
  | { t: "tick"; ms: number };

const ops: fc.Arbitrary<Op[]> = fc.array(
  fc.oneof(
    { weight: 6, arbitrary: fc.record({ t: fc.constant("take" as const), who: person }) },
    { weight: 2, arbitrary: fc.record({ t: fc.constant("pass" as const), from: person, to: person }) },
    { weight: 2, arbitrary: fc.record({ t: fc.constant("release" as const), from: person }) },
    { weight: 5, arbitrary: fc.record({ t: fc.constant("tick" as const), ms: tick }) },
  ),
  { maxLength: 40 },
);

function world() {
  const store = memoryStore();
  const clock = { now: T0 };
  return { store, clock, baton: createBaton({ now: () => clock.now, store, holdMs: HOLD }) };
}

const must = (s: StatusAnswer): Extract<StatusAnswer, { result: "status" }> => {
  if (!("result" in s)) throw new Error("no status");
  return s;
};

describe("Property 11: the lease", () => {
  it("(a) one holder, (b) every earlier fence is stale, (c) fences never go down or repeat, (d) the head of the queue is next", async () => {
    await fc.assert(
      fc.asyncProperty(ops, async (sequence) => {
        const { store, clock, baton } = world();
        const issued = new Map<number, string>(); // fence -> the one caller who was given it
        let maxIssued = -1;
        let highest: number | null = null; // the guard of a deploy target that accepts every fence it is given

        for (const [n, op] of sequence.entries()) {
          const key = `k${n}`;
          const pre = await baton.status(TOKEN);

          if (op.t === "tick") {
            clock.now += op.ms;
          } else if (op.t === "take") {
            const got: TakeAnswer = await baton.take(TOKEN, op.who, key);
            if ("result" in pre && "result" in got) {
              const head = pre.queue[0];
              if (pre.expired && op.who !== pre.holder) {
                // (d) a queued caller is not lost by an expiry: the head is next. With an empty queue the first caller is.
                if (head === undefined || head === op.who) expect(got).toEqual({ result: "received", fence: pre.fence + 1 });
                else expect(got.result).toBe("queued");
              }
              if (pre.expired && op.who === pre.holder) expect(got).toEqual({ result: "lost", holder: pre.holder, state: "held", expired: true });
            }
            if ("result" in got && (got.result === "received" || got.result === "already-holding")) {
              // (c) a fence is new when it is received, and never given to two callers.
              if (got.result === "received") expect(got.fence).toBeGreaterThan(maxIssued);
              else expect(got.fence).toBeGreaterThanOrEqual(maxIssued);
              const had = issued.get(got.fence);
              if (had !== undefined) expect(had).toBe(op.who);
              issued.set(got.fence, op.who);
              maxIssued = Math.max(maxIssued, got.fence);
              const verdict = acceptFence(highest, got.fence);
              expect(verdict.ok).toBe(true);
              if (verdict.ok) highest = verdict.highest;
            }
          } else if (op.t === "pass") {
            const got = await baton.pass(TOKEN, op.from, op.to, key);
            if ("result" in pre && pre.expired && pre.holder === op.from) expect(got).toEqual({ error: "not-holder" });
          } else {
            const got = await baton.pass(TOKEN, op.from, undefined, key);
            if ("result" in pre && pre.expired && pre.holder === op.from) expect(got).toEqual({ error: "not-holder" });
          }

          const status = await baton.status(TOKEN);
          if (!("result" in status)) continue;

          // (a) exactly one holder on record, never queued, and no gap in the history
          expect(status.queue).not.toContain(status.holder);
          expect(new Set(status.queue).size).toBe(status.queue.length);
          const hops = await store.hops(TOKEN);
          expect(hops.map((h) => h.version)).toEqual(hops.map((_, i) => i));
          expect(hops.at(-1)!.to).toBe(status.holder);
          // and at most one caller holds the right: nobody at all when it is expired or released
          const current: string[] = [];
          for (const who of PEOPLE) {
            const answer = await baton.check(TOKEN, who, status.fence);
            if ("result" in answer && answer.result === "current") current.push(who);
          }
          expect(current.length).toBeLessThanOrEqual(1);
          if (status.expired || status.state !== "held") expect(current).toEqual([]);
          else expect(current).toEqual([status.holder]);

          // (b) every number given before the right changed hands is stale to `check` and to the guard
          for (const fence of issued.keys()) {
            if (fence >= status.fence) continue;
            for (const who of PEOPLE) expect(await baton.check(TOKEN, who, fence)).toMatchObject({ result: "stale" });
            if (highest !== null && highest > fence) expect(acceptFence(highest, fence).ok).toBe(false);
          }
        }
      }),
      { numRuns },
    );
  });

  it("(d) with a queue, the expiry loses nobody: the others wait their turn, the head receives, the rest keep their order", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.integer({ min: 0, max: 9 }), { minLength: 1, maxLength: 6 }),
        fc.integer({ min: 0, max: 5 * HOLD }),
        async (ids, extra) => {
          const { baton, clock } = world();
          const waiters = ids.map((i) => `w${i}`);
          await baton.take(TOKEN, "owner", "create");
          for (const w of waiters) await baton.take(TOKEN, w, `q-${w}`);

          clock.now += HOLD + extra;
          // Nothing has moved yet: time alone changes nothing, but the holder's right is gone and the queue is intact.
          expect(must(await baton.status(TOKEN))).toMatchObject({ holder: "owner", expired: true, leftMs: 0, queue: waiters });
          expect(await baton.check(TOKEN, "owner", 0)).toEqual({ result: "stale", holder: "owner", state: "held", fence: 0, expired: true });

          // The ones behind the head are still queued in the same places.
          for (const [i, w] of waiters.entries()) {
            if (i === 0) continue;
            expect(await baton.take(TOKEN, w, `again-${w}`)).toEqual({ result: "queued", position: i + 1 });
          }
          expect(await baton.take(TOKEN, waiters[0]!, "head")).toEqual({ result: "received", fence: 1 });
          expect(must(await baton.status(TOKEN))).toMatchObject({ holder: waiters[0], state: "held", expired: false, queue: waiters.slice(1) });
        },
      ),
      { numRuns },
    );
  });
});

describe("the old holder after an expiry", () => {
  it("is told by every answer that it no longer holds the right, and the new holder has a higher fence", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 3 * HOLD }), async (extra) => {
        const { store, clock, baton } = world();
        expect(await baton.take(TOKEN, "agent", "a1")).toEqual({ result: "received", fence: 0 });
        expect(await baton.take(TOKEN, "ci", "c1")).toEqual({ result: "queued", position: 1 });
        clock.now += HOLD + extra;

        expect(await baton.check(TOKEN, "agent", 0)).toEqual({ result: "stale", holder: "agent", state: "held", fence: 0, expired: true });
        expect(await baton.take(TOKEN, "agent", "a2")).toEqual({ result: "lost", holder: "agent", state: "held", expired: true });
        const hops = (await store.hops(TOKEN)).length;
        expect(await baton.pass(TOKEN, "agent", "bob", "a3")).toEqual({ error: "not-holder" });
        expect(await baton.pass(TOKEN, "agent", undefined, "a4")).toEqual({ error: "not-holder" });
        expect(await store.getIdempotency(TOKEN, "a3")).toBeNull();
        expect((await store.hops(TOKEN)).length).toBe(hops);

        expect(await baton.take(TOKEN, "ci", "c2")).toEqual({ result: "received", fence: 1 });
        expect(await baton.check(TOKEN, "agent", 0)).toMatchObject({ result: "stale", holder: "ci", fence: 1 });
        expect(await baton.check(TOKEN, "ci", 1)).toEqual({ result: "current", fence: 1 });
        const verdict = acceptFence(1, 0);
        expect(verdict.ok).toBe(false);
      }),
      { numRuns },
    );
  });
});
