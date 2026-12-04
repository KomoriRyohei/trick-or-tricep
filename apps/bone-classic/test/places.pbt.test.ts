import { doStore } from "@one-baton/kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createPlaces } from "../src/game/places.ts";
import { memoryStorage } from "../src/game/storage.ts";
import { fakeClock } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 100);

async function newPlaces() {
  const clock = fakeClock();
  const places = createPlaces({ store: doStore(memoryStorage()), now: clock.now });
  await places.ensure();
  return { places, clock };
}

describe("H1: one holder per place, exactly one winner of a race (requirements 23.5, 23.6)", () => {
  it("of any number of people claiming one place at the same instant, exactly one is placed and the rest are told it is taken", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 6 }), fc.integer({ min: 0, max: 4 }), async (people, place) => {
        const { places } = await newPlaces();
        // no chain here: the kit's own conditional write is the guard
        const answers = await Promise.all(Array.from({ length: people }, (_, i) => places.claim(place, `p${i}`, `k${i}`)));
        const placed = answers.filter((a) => "result" in a && a.result === "placed");
        const taken = answers.filter((a) => "result" in a && a.result === "taken");
        expect(placed.length).toBe(1);
        expect(taken.length).toBe(people - 1);
        const v = await places.view(place);
        expect(v.status).toBe("held");
        expect(v.person).not.toBeNull();
      }),
      { numRuns: runs },
    );
  });

  it("a loser of a race never receives the place later: after the winner leaves, the house fills it", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 5 }), async (people) => {
        const { places } = await newPlaces();
        await Promise.all(Array.from({ length: people }, (_, i) => places.claim(0, `p${i}`, `k${i}`)));
        expect(await places.release(0, "leave")).toBe(true);
        const v = await places.view(0);
        expect(v.free).toBe(true);
        expect(v.person).toBeNull();
        expect(v.status).toBe("released");
      }),
      { numRuns: runs },
    );
  });
});

describe("H4: the fence in the batons (requirements 23.12)", () => {
  it("goes up at each claim and each release, and stays where it is for a look", async () => {
    const { places } = await newPlaces();
    const f0 = (await places.view(2)).fence;
    expect((await places.view(2)).fence).toBe(f0);
    const a = await places.claim(2, "ann", "k1");
    expect(a).toMatchObject({ result: "placed" });
    const f1 = (await places.view(2)).fence;
    expect(f1).toBeGreaterThan(f0);
    expect((await places.view(2)).fence).toBe(f1);
    await places.release(2, "leave");
    const f2 = (await places.view(2)).fence;
    expect(f2).toBeGreaterThan(f1);
    const b = await places.claim(2, "ann", "k2");
    expect(b).toMatchObject({ result: "placed" });
    expect((await places.view(2)).fence).toBeGreaterThan(f2);
  });

  it("a person who stepped off takes a place again like anyone, with a fresh key", async () => {
    const { places } = await newPlaces();
    await places.claim(0, "ann", "k1");
    await places.release(0, "leave");
    expect(await places.claim(0, "ann", "k2")).toMatchObject({ result: "placed" });
  });

  it("a place that is held is taken by nobody else, and the answer says so without changing it", async () => {
    const { places } = await newPlaces();
    await places.claim(1, "ann", "k1");
    const before = await places.view(1);
    expect(await places.claim(1, "bob", "k2")).toEqual({ result: "taken" });
    const after = await places.view(1);
    expect(after.person).toBe("ann");
    expect(after.fence).toBe(before.fence);
  });
});
