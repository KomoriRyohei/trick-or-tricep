import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIRM_MS, createOnCall } from "../on-call.ts";

const PEOPLE = ["ana", "ben", "cho", "dan"] as const;
const MIN = 60_000;

function make() {
  const clock = { now: 1_700_000_000_000 };
  const rota = createOnCall(() => clock.now);
  return { rota, clock };
}

describe("on call", () => {
  it("is handed to a named person, who confirms it", async () => {
    const { rota } = make();
    await rota.start("ana");
    expect(await rota.whoIsOnCall()).toBe("ana");
    expect(await rota.handOver("ana", "ben", "h1")).toMatchObject({ result: "handed" });
    expect(await rota.whoIsOnCall()).toBe("ben");
    expect(await rota.takeOver("ben", "c1")).toMatchObject({ result: "received" });
    expect(await rota.whoIsOnCall()).toBe("ben");
  });

  it("is taken over when the hand-over is not confirmed in time, and not before", async () => {
    const { rota, clock } = make();
    await rota.start("ana");
    await rota.handOver("ana", "ben", "h1"); // ben never confirms
    clock.now += CONFIRM_MS - MIN;
    expect(await rota.takeOver("cho", "c1")).toMatchObject({ result: "queued" });
    expect(await rota.whoIsOnCall()).toBe("ben");
    clock.now += 2 * MIN;
    expect(await rota.takeOver("dan", "c2")).toMatchObject({ result: "received" });
    expect(await rota.whoIsOnCall()).toBe("dan");
  });

  it("a resent hand-over changes nothing", async () => {
    const { rota } = make();
    await rota.start("ana");
    const first = await rota.handOver("ana", "ben", "h1");
    expect(await rota.handOver("ana", "ben", "h1")).toEqual(first);
    expect(await rota.whoIsOnCall()).toBe("ben");
  });

it("whatever happens (any order, any clock, resends under new keys, refused hand-overs), the one on call is always one of the people", async () => {
    const step = fc.record({
      op: fc.constantFrom("handOver" as const, "takeOver" as const),
      a: fc.constantFrom(...PEOPLE),
      b: fc.constantFrom(...PEOPLE),
      ms: fc.integer({ min: 0, max: 2 * CONFIRM_MS }),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 40 }), async (steps) => {
        const { rota, clock } = make();
        await rota.start("ana");
        for (const [i, s] of steps.entries()) {
          clock.now += s.ms;
          if (s.op === "handOver") await rota.handOver(s.a, s.b, `k${i}`);
          else await rota.takeOver(s.a, `k${i}`);
          expect(PEOPLE).toContain(await rota.whoIsOnCall());
        }
      }),
      { numRuns: Number(process.env.PBT_RUNS ?? 200) },
    );
  });
});
