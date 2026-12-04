import { memoryStore } from "@one-baton/kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBaton } from "../../../archive/deploy-baton/src/baton.ts";
import { alarmAt, planAlarm } from "../src/lease.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const T = "deploy:web";
const HOLD = 1000;
const PEOPLE = ["a", "b", "c", "d"] as const;
const who = fc.constantFrom(...PEOPLE);

type Op = { t: "take"; p: string } | { t: "release"; p: string } | { t: "passTo"; p: string; to: string } | { t: "wait"; ms: number };
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ t: fc.constant("take" as const), p: who }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("release" as const), p: who }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("passTo" as const), p: who, to: who }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("wait" as const), ms: fc.integer({ min: 0, max: 2500 }) }) },
);

/** A Deploy Baton token, a clock we move by hand, and the alarm the way the Durable Object keeps it: set from the state after each write. */
async function world() {
  let clock = 10_000;
  const store = memoryStore();
  const baton = createBaton({ now: () => clock, store, holdMs: HOLD });
  let alarm: number | null = null;
  const resync = async () => {
    alarm = alarmAt((await store.load(T))?.state ?? null, HOLD);
  };
  const ring = async () => {
    const plan = planAlarm((await store.load(T))?.state ?? null, clock, HOLD);
    if (plan.kind === "expire") await baton.expire(T);
    await resync();
  };
  /** Move the clock; every alarm that falls on the way rings at its own time. */
  const advance = async (ms: number) => {
    const target = clock + ms;
    for (let guard = 0; alarm !== null && alarm <= target; guard++) {
      if (guard > 50) throw new Error("the alarm keeps ringing without moving the state");
      clock = Math.max(clock, alarm);
      await ring();
    }
    clock = target;
  };
  await baton.take(T, "a", "first");
  await resync();
  return { baton, store, advance, resync, now: () => clock };
}

describe("alarm hand-over (Deploy Baton)", () => {
  it("never two holders, a fence never repeats for another holder, an old fence is stale, and no hold stays expired", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(op, { maxLength: 40 }), async (ops) => {
        const w = await world();
        const holderOf = new Map<number, string>(); // fence -> the holder it was given to
        let n = 0;
        for (const o of ops) {
          const before = await w.baton.status(T);
          if (!("holder" in before)) throw new Error("the token vanished");
          if (o.t === "wait") {
            await w.advance(o.ms);
          } else {
            const key = `k${n++}`;
            if (o.t === "take") {
              const answer = await w.baton.take(T, o.p, key);
              // A caller who was handed the right (by the alarm or by a pass) and takes it receives it with the fence status showed.
              if (before.holder === o.p && before.state === "delivered" && !before.expired && before.leftMs > 0) {
                expect(answer).toEqual({ result: "received", fence: before.fence });
              }
            } else if (o.t === "release") await w.baton.pass(T, o.p, undefined, key);
            else await w.baton.pass(T, o.p, o.to, key);
            await w.resync();
          }

          const loaded = (await w.store.load(T))!;
          const hops = await w.store.hops(T);
          // One holder, always a participant; versions run 0, 1, 2 … with no gap; the holder is the last hop's `to`.
          expect(typeof loaded.state.holder).toBe("string");
          hops.forEach((h, i) => expect(h.version).toBe(i));
          expect(hops.at(-1)!.to).toBe(loaded.state.holder);
          expect(loaded.state.version).toBe(hops.length - 1);

          const status = await w.baton.status(T);
          if (!("holder" in status)) throw new Error("no status");
          // A fence belongs to one holder for good.
          const known = holderOf.get(status.fence);
          if (known !== undefined) expect(known).toBe(status.holder);
          holderOf.set(status.fence, status.holder);
          for (const [fence, holder] of holderOf) {
            if (fence === status.fence) continue;
            const checked = await w.baton.check(T, holder, fence);
            expect("result" in checked ? checked.result : checked.error).toBe("stale");
          }
          // With every alarm rung on time, no hold is left expired: the right has moved on by itself.
          expect(status.expired).toBe(false);
        }
      }),
      { numRuns: runs },
    );
  });

  it("example: the head of the queue is handed the right when the hold runs out, and its take is `received` with the same fence", async () => {
    const w = await world();
    expect(await w.baton.take(T, "b", "kb")).toEqual({ result: "queued", position: 1 });
    expect(await w.baton.take(T, "c", "kc")).toEqual({ result: "queued", position: 2 });
    await w.advance(HOLD - 1);
    expect(await w.baton.status(T)).toMatchObject({ holder: "a", state: "held", version: 0 });
    await w.advance(1);
    // Nobody asked: status already names b, with a new fence, and c is still waiting.
    expect(await w.baton.status(T)).toMatchObject({ holder: "b", state: "delivered", fence: 1, queue: ["c"], expired: false });
    expect(await w.baton.take(T, "b", "kb2")).toEqual({ result: "received", fence: 1 });
    expect(await w.baton.take(T, "b", "kb3")).toEqual({ result: "already-holding", fence: 1 });
    // The old holder's fence is stale.
    expect(await w.baton.check(T, "a", 0)).toMatchObject({ result: "stale", holder: "b", fence: 1 });
    expect(await w.baton.pass(T, "a", "d", "ka")).toEqual({ error: "not-holder" });
  });

  it("example: with nobody queued the right is released when the hold runs out, and the next take receives it", async () => {
    const w = await world();
    await w.advance(HOLD);
    expect(await w.baton.status(T)).toMatchObject({ holder: "a", state: "released", fence: 0 });
    expect(await w.baton.take(T, "b", "kb")).toEqual({ result: "received", fence: 1 });
  });

  it("the alarm is set for the end of a hold, and only then", () => {
    fc.assert(
      fc.property(fc.constantFrom("held", "delivered", "released"), fc.integer({ min: 0, max: 1e12 }), fc.integer({ min: 1000, max: 1e7 }), fc.integer({ min: 0, max: 1e7 }), (status, since, hold, later) => {
        const state = { status, since };
        expect(alarmAt(state, hold)).toBe(status === "held" ? since + hold : null);
        const plan = planAlarm(state, since + later, hold);
        if (status !== "held") expect(plan.kind).toBe("none");
        else expect(plan.kind).toBe(later >= hold ? "expire" : "later");
      }),
      { numRuns: runs },
    );
  });
});
