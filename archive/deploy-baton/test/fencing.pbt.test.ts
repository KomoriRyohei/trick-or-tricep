import { memoryStore } from "@one-baton/kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deploy } from "../demo/deploy.ts";
import { createBaton, type PassAnswer, type TakeAnswer } from "../src/baton.ts";
import { acceptFence } from "../src/fence.ts";

const numRuns = Number(process.env.PBT_RUNS ?? 200);
const T0 = 1_700_000_000_000;
const TOKEN = "deploy:web";
// The limits of the spec, written out here and not imported from the code under test.
const MAX = 30 * 60_000;
const LEASE = 10 * 60_000;
const PEOPLE = ["alice", "bob", "carol", "dave", "erin"];

const person = fc.constantFrom(...PEOPLE);
const tick = fc.oneof(fc.constantFrom(0, 1, LEASE - 1, LEASE, LEASE + 1, MAX - 1, MAX, MAX + 1), fc.integer({ min: 0, max: 2_400_000 }));

type Op =
  | { t: "take"; who: string }
  | { t: "pass"; from: string; to: string }
  | { t: "release"; from: string }
  | { t: "tick"; ms: number }
  | { t: "resend"; i: number };

const ops: fc.Arbitrary<Op[]> = fc.array(
  fc.oneof(
    { weight: 6, arbitrary: fc.record({ t: fc.constant("take" as const), who: person }) },
    { weight: 3, arbitrary: fc.record({ t: fc.constant("pass" as const), from: person, to: person }) },
    { weight: 2, arbitrary: fc.record({ t: fc.constant("release" as const), from: person }) },
    { weight: 3, arbitrary: fc.record({ t: fc.constant("tick" as const), ms: tick }) },
    { weight: 3, arbitrary: fc.record({ t: fc.constant("resend" as const), i: fc.nat(1000) }) },
  ),
  { maxLength: 40 },
);

interface SentTake {
  who: string;
  run: () => Promise<TakeAnswer>;
}

/**
 * Runs a sequence on the core and checks Property 8 after every step. Returns who was given which fence,
 * for the guard tests that follow.
 */
async function playFenced(sequence: Op[]): Promise<Map<number, string>> {
  const store = memoryStore();
  const clock = { now: T0 };
  const baton = createBaton({ now: () => clock.now, store, holdMs: MAX });

  const owners = new Map<number, string>(); // fence -> the one caller who was given it
  const sentTakes: SentTake[] = [];
  let prev: { fence: number; holder: string } | null = null;

  const noteAnswer = (who: string, a: TakeAnswer, status: { fence: number; holder: string; state: string; expired: boolean }) => {
    if ("result" in a && (a.result === "received" || a.result === "already-holding")) {
      // A fence goes only to the holder now, in the state "held", whose hold has not expired, and it is the current one.
      expect(status.holder).toBe(who);
      expect(status.state).toBe("held");
      expect(status.expired).toBe(false);
      expect(a.fence).toBe(status.fence);
      // No fence is ever given to two different callers.
      const had = owners.get(a.fence);
      if (had !== undefined) expect(had).toBe(who);
      owners.set(a.fence, who);
    } else if ("result" in a && a.result === "lost") {
      expect(a).toEqual({ result: "lost", holder: status.holder, state: status.state, ...(status.expired ? { expired: true } : {}) });
      expect(status.holder === who && status.state === "held" && !status.expired).toBe(false);
    }
  };

  for (const [n, op] of sequence.entries()) {
    const key = `k${n}`;
    let tookWho: string | undefined;
    let tookAnswer: TakeAnswer | undefined;
    let resent: { sent: SentTake; answer: TakeAnswer } | undefined;

    if (op.t === "tick") clock.now += op.ms;
    else if (op.t === "take") {
      const run = () => baton.take(TOKEN, op.who, key);
      tookWho = op.who;
      tookAnswer = await run();
      sentTakes.push({ who: op.who, run });
    } else if (op.t === "pass") await baton.pass(TOKEN, op.from, op.to, key);
    else if (op.t === "release") await baton.pass(TOKEN, op.from, undefined, key);
    else if (sentTakes.length > 0) {
      const sent = sentTakes[op.i % sentTakes.length]!;
      resent = { sent, answer: await sent.run() };
    }

    const status = await baton.status(TOKEN);
    if (!("result" in status)) {
      // Nothing exists yet: nothing to number, and `check` says so.
      expect(prev).toBeNull();
      expect(await baton.check(TOKEN, "alice", 0)).toEqual({ error: "no-such-token" });
      continue;
    }

    // The fence is the version, never goes down, and goes up by one exactly when the holder changed.
    expect(status.fence).toBe(status.version);
    if (prev === null) expect(status.fence).toBe(0);
    else {
      const delta = status.fence - prev.fence;
      expect([0, 1]).toContain(delta);
      expect(delta === 1).toBe(status.holder !== prev.holder);
    }
    prev = { fence: status.fence, holder: status.holder };

    if (tookWho !== undefined && tookAnswer !== undefined) noteAnswer(tookWho, tookAnswer, status);
    if (resent) {
      const { sent, answer } = resent;
      // A resend of a take that was `received`, `already-holding` or `lost` is judged against the token as it is now.
      // (A resend of a `queued` take gets its recorded place back, and has no fence to judge.)
      if ("result" in answer && answer.result !== "queued") {
        const holds = status.holder === sent.who && status.state === "held" && !status.expired;
        expect(answer.result === "lost").toBe(!holds);
      }
      noteAnswer(sent.who, answer, status);
    }

    // `check` is current if and only if the caller is the holder, the state is "held", and the number is the current fence.
    for (const who of PEOPLE) {
      for (const f of [status.fence - 1, status.fence, status.fence + 1]) {
        if (f < 0) continue;
        const answer = await baton.check(TOKEN, who, f);
        if (who === status.holder && status.state === "held" && !status.expired && f === status.fence) {
          expect(answer).toEqual({ result: "current", fence: f });
        } else {
          expect(answer).toEqual({ result: "stale", holder: status.holder, state: status.state, fence: status.fence, ...(status.expired ? { expired: true } : {}) });
        }
      }
    }
  }
  return owners;
}

describe("Property 8: the fencing number", () => {
  it("never goes down, goes up by one exactly when the holder changes, is never given to two callers, and is judged by check", async () => {
    await fc.assert(fc.asyncProperty(ops, async (sequence) => void (await playFenced(sequence))), { numRuns });
  });

  it("the first holder has fence 0, and a late take by the old holder is lost, not given the new number", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(person, { minLength: 2, maxLength: 2 }), async ([a, b]) => {
        const baton = createBaton({ now: () => T0 });
        expect(await baton.take(TOKEN, a!, "a-1")).toEqual({ result: "received", fence: 0 });
        expect(await baton.pass(TOKEN, a!, b!, "a-pass")).toMatchObject({ result: "handed", version: 1 });
        expect(await baton.take(TOKEN, b!, "b-1")).toEqual({ result: "received", fence: 1 });
        // A re-sends its first take. The token is now B's, at fence 1: A must not be told it holds anything.
        expect(await baton.take(TOKEN, a!, "a-1")).toEqual({ result: "lost", holder: b, state: "held" });
        expect(await baton.check(TOKEN, a!, 0)).toMatchObject({ result: "stale", holder: b, fence: 1 });
        expect(await baton.check(TOKEN, b!, 1)).toEqual({ result: "current", fence: 1 });
      }),
      { numRuns },
    );
  });

  it("check refuses what is not a name, a token or a whole number from 0 up", async () => {
    const baton = createBaton({ now: () => T0 });
    await baton.take(TOKEN, "alice", "k");
    for (const f of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60]) expect(await baton.check(TOKEN, "alice", f)).toEqual({ error: "bad-input" });
    expect(await baton.check(TOKEN, "a b", 0)).toEqual({ error: "bad-input" });
    expect(await baton.check("a b", "alice", 0)).toEqual({ error: "bad-input" });
  });
});

describe("Property 9: the guard never accepts an older number", () => {
  const value = fc.oneof(
    { weight: 6, arbitrary: fc.integer({ min: 0, max: 12 }) },
    { weight: 1, arbitrary: fc.integer({ min: -5, max: -1 }) },
    { weight: 1, arbitrary: fc.constantFrom<unknown>(1.5, Number.NaN, Infinity, -Infinity, 2 ** 60) },
    { weight: 1, arbitrary: fc.constantFrom<unknown>("3", "x", "", null, undefined, true, {}, []) },
  );
  const isFence = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

  it("accepted numbers never go down, anything lower than the highest is rejected, and a rejection changes nothing", () => {
    fc.assert(
      fc.property(fc.array(value, { maxLength: 60 }), (values) => {
        let highest: number | null = null;
        const accepted: number[] = [];
        for (const v of values) {
          const r = acceptFence(highest, v);
          if (!isFence(v)) {
            expect(r).toEqual({ ok: false, highest, reason: "invalid" });
          } else if (highest !== null && v < highest) {
            expect(r).toEqual({ ok: false, highest, reason: "stale" });
          } else {
            expect(r).toEqual({ ok: true, highest: v });
            accepted.push(v);
            highest = v;
          }
        }
        expect(accepted).toEqual([...accepted].sort((x, y) => x - y));
        expect(highest).toBe(accepted.length ? Math.max(...accepted) : null);
      }),
      { numRuns: numRuns * 3 },
    );
  });

  it("an equal number is accepted (the same holder acting again)", () => {
    fc.assert(
      fc.property(fc.nat(1000), (n) => {
        // A block body on purpose: a property that returns the value of `expect(...)` is read by fast-check as its result.
        expect(acceptFence(n, n)).toEqual({ ok: true, highest: n });
      }),
      { numRuns },
    );
  });

  it("with the numbers the core really gave, once a later holder's number is accepted every earlier holder's number is rejected", async () => {
    await fc.assert(
      fc.asyncProperty(ops, fc.array(fc.nat(), { maxLength: 40 }), async (sequence, shuffle) => {
        const owners = await playFenced(sequence);
        const fences = [...owners.keys()];

        // Each number belongs to one holder, so numbers of different holders are different numbers.
        const sorted = [...fences].sort((x, y) => x - y);
        if (sorted.length >= 2) {
          const newest = sorted.at(-1)!;
          const first = acceptFence(null, newest);
          expect(first).toEqual({ ok: true, highest: newest });
          for (const older of sorted.slice(0, -1)) expect(acceptFence(newest, older)).toEqual({ ok: false, highest: newest, reason: "stale" });
        }

        // And in any order of arrival, only numbers not lower than the highest so far get through.
        const arrival = fences.map((f, i) => ({ f, k: shuffle[i] ?? i })).sort((x, y) => x.k - y.k).map((x) => x.f);
        let highest: number | null = null;
        for (const f of arrival) {
          const r = acceptFence(highest, f);
          if (highest !== null && f < highest) expect(r.ok).toBe(false);
          else {
            expect(r.ok).toBe(true);
            highest = f;
          }
        }
      }),
      { numRuns },
    );
  });

  it("the example deploy refuses a stale number and leaves what it stored as it was", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 10 }), { maxLength: 30 }), (fences) => {
        let text: string | null = null;
        const io = { read: () => text, write: (t: string) => void (text = t) };
        let highest: number | null = null;
        for (const f of fences) {
          const r = deploy(["--target", "web", "--fence", String(f)], io);
          if (highest !== null && f < highest) {
            expect(r).toEqual({ code: 1, line: `refused: stale fence ${f} (highest accepted ${highest})` });
            expect(text).toBe(String(highest));
          } else {
            expect(r).toEqual({ code: 0, line: `deployed web with fence ${f}` });
            highest = f;
            expect(text).toBe(String(f));
          }
        }
      }),
      { numRuns },
    );
  });

  it("the example deploy: a fence that is not a whole number is refused, wrong use exits 2, a damaged state file exits 2", () => {
    const store = (initial: string | null) => {
      let text = initial;
      return { io: { read: () => text, write: (t: string) => void (text = t) }, get: () => text };
    };
    const a = store("4");
    expect(deploy(["--target", "web", "--fence", "x"], a.io)).toEqual({ code: 1, line: "refused: invalid fence" });
    expect(deploy(["--target", "web", "--fence", "-1"], a.io)).toEqual({ code: 1, line: "refused: invalid fence" });
    expect(a.get()).toBe("4");
    expect(deploy(["--target", "web"], a.io).code).toBe(2);
    expect(deploy(["--fence", "4"], a.io).code).toBe(2);
    expect(deploy(["--target", "../web", "--fence", "4"], a.io).code).toBe(2);
    expect(deploy(["--target", "web", "--fence", "4", "--nope", "x"], a.io).code).toBe(2);
    expect(deploy(["--target", "web", "--fence", "4"], store("banana").io).code).toBe(2);
  });
});
