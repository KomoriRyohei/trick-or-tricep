import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBaton } from "../src/baton.ts";
import { DEMO_CALLERS, DEMO_TOKEN } from "../src/board.ts";
import { DEMO_HOLD_MS, MIN_STEP_MS, performLoopStep, planStep, type LoopView } from "../src/demo-loop.ts";

/**
 * Property 13: the demo loop keeps the promises of the kit. The loop runs on the real baton at a clock the test moves, with
 * waits longer than planned (up to 20 minutes) mixed in, as when nobody watched for a while.
 */

const numRuns = Number(process.env.PBT_RUNS ?? 200);
const T0 = 1_700_000_000_000;
const MAX_PLANNED_MS = DEMO_HOLD_MS + 5_000;
const callers: readonly string[] = DEMO_CALLERS;

describe("the demo loop on the real baton", () => {
  it("one holder, nobody twice in the queue, the fence never down, never stopped with a waiting queue and no holder", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.nat(1_200_000), { minLength: 1, maxLength: 80 }), async (extras) => {
        const clock = { now: T0 };
        const baton = createBaton({ now: () => clock.now, holdMs: DEMO_HOLD_MS, deliveryLeaseMs: DEMO_HOLD_MS });
        let lastFence = -1;
        for (const [n, extra] of extras.entries()) {
          const plan = await performLoopStep(baton, n);
          expect(plan.delayMs).toBeGreaterThanOrEqual(MIN_STEP_MS);
          expect(plan.delayMs).toBeLessThanOrEqual(MAX_PLANNED_MS);
          clock.now += plan.delayMs + extra;

          const status = await baton.status(DEMO_TOKEN);
          if (!("result" in status)) throw new Error(`the token must exist after the first step, got ${JSON.stringify(status)}`);
          expect(callers).toContain(status.holder);
          expect(status.queue).not.toContain(status.holder);
          expect(new Set(status.queue).size).toBe(status.queue.length);
          for (const name of status.queue) expect(callers).toContain(name);
          expect(status.fence).toBeGreaterThanOrEqual(lastFence);
          lastFence = status.fence;
          // A token that is let go has nobody waiting: the loop never leaves a waiting queue behind a released token.
          if (status.state === "released") expect(status.queue).toEqual([]);
          // Held or delivered, the time left is never longer than the 20-second hold: no "9 min" next to a 20-second hold.
          expect(status.leftMs).toBeLessThanOrEqual(DEMO_HOLD_MS);
        }
      }),
      { numRuns },
    );
  });

  it("moves: with no extra wait, the fence has gone up by at least 8 after 60 steps, and a hold has run out at least once", async () => {
    const clock = { now: T0 };
    const baton = createBaton({ now: () => clock.now, holdMs: DEMO_HOLD_MS, deliveryLeaseMs: DEMO_HOLD_MS });
    let expiries = 0;
    for (let n = 0; n < 60; n++) {
      const before = await baton.status(DEMO_TOKEN);
      if ("result" in before && before.expired) expiries++;
      const plan = await performLoopStep(baton, n);
      clock.now += plan.delayMs;
    }
    const status = await baton.status(DEMO_TOKEN);
    if (!("result" in status)) throw new Error("the token must exist");
    expect(status.fence).toBeGreaterThanOrEqual(8);
    expect(expiries).toBeGreaterThanOrEqual(1);
  });
});

describe("the delivery lease option", () => {
  it("sets how long a delivered baton can wait, defaults to 10 minutes, and refuses a value that is not a whole number of at least 1000 ms", async () => {
    const clock = { now: T0 };
    const short = createBaton({ now: () => clock.now, holdMs: DEMO_HOLD_MS, deliveryLeaseMs: DEMO_HOLD_MS });
    const normal = createBaton({ now: () => clock.now });
    for (const baton of [short, normal]) {
      await baton.take("deploy:x", "ann", "k1");
      await baton.pass("deploy:x", "ann", "ben", "k2");
    }
    expect(await short.status("deploy:x")).toMatchObject({ state: "delivered", leftMs: DEMO_HOLD_MS });
    expect(await normal.status("deploy:x")).toMatchObject({ state: "delivered", leftMs: 600_000 });
    for (const bad of [0, 999, 1.5, Number.NaN]) {
      expect(() => createBaton({ now: () => clock.now, deliveryLeaseMs: bad })).toThrow(RangeError);
    }
  });
});

describe("planStep", () => {
  const name = fc.constantFrom(...DEMO_CALLERS);
  const view: fc.Arbitrary<LoopView> = name.chain((holder) =>
    fc.record({
      holder: fc.constant<string>(holder),
      state: fc.constantFrom("held" as const, "delivered" as const, "released" as const),
      expired: fc.boolean(),
      leftMs: fc.integer({ min: 0, max: DEMO_HOLD_MS }),
      queue: fc.uniqueArray(fc.constantFrom(...DEMO_CALLERS.filter((c) => c !== holder)), { maxLength: 2 }),
    }),
  );

  it("names only the three callers, never lets the holder take a token it already holds, and always waits 6 seconds or more", () => {
    fc.assert(
      fc.property(fc.option(view, { nil: null }), fc.nat(1000), (v, n) => {
        const plan = planStep(v, n);
        expect(plan.delayMs).toBeGreaterThanOrEqual(MIN_STEP_MS);
        expect(plan.delayMs).toBeLessThanOrEqual(MAX_PLANNED_MS);
        const { action } = plan;
        if (action.kind === "take") {
          expect(callers).toContain(action.as);
          // Only a delivered holder takes its own token (the confirmation).
          if (v !== null && v.state !== "delivered") expect(action.as).not.toBe(v.holder);
          if (v !== null && v.state === "delivered") expect(action.as).toBe(v.holder);
        } else if (action.kind === "pass") {
          expect(v).not.toBeNull();
          expect(action.as).toBe(v!.holder);
          if (action.to !== undefined) expect(action.to).not.toBe(v!.holder);
        }
      }),
      { numRuns },
    );
  });

  it("a token that does not exist is taken first", () => {
    expect(planStep(null, 0).action).toEqual({ kind: "take", as: "ana" });
  });
});
