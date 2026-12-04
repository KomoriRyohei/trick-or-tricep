import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createContest } from "../src/game/contest.ts";
import { memoryStorage } from "../src/game/storage.ts";
import { LEASE_MS } from "../src/shared/contest.ts";
import { fakeClock } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 25);

function make(id = "abcd1234") {
  const clock = fakeClock();
  const storage = memoryStorage();
  const contest = createContest({ storage, now: clock.now, id });
  return { contest, clock, storage };
}
type Body = {
  places: { place: number; fence: number; house: boolean; mine: boolean; name: string }[];
  me: { place: number | null };
  audience: { name: string }[];
  record: { text: string }[];
};
const read = async (c: ReturnType<typeof make>["contest"], me: string): Promise<Body> => (await c.state({ me })).body as Body;
const step = (c: ReturnType<typeof make>["contest"], me: string, key: string, place?: number, name?: string) =>
  c.step({ me, key, kind: "skeleton", ...(place === undefined ? {} : { place }), ...(name === undefined ? {} : { name }) });

describe("the first state of a contest (requirements 23.11, 23.12)", () => {
  it("has five places, all house entrants, numbered 1 to 5, each labelled house", async () => {
    const { contest } = make();
    const s = await read(contest, "ann");
    expect(s.places.map((p) => p.place)).toEqual([0, 1, 2, 3, 4]);
    expect(s.places.every((p) => p.house && !p.mine)).toBe(true);
  });
});

type Cmd = { k: "step"; who: number; place?: number } | { k: "leave"; who: number } | { k: "wait"; ms: number } | { k: "beat"; who: number } | { k: "look"; who: number };
const cmd: fc.Arbitrary<Cmd> = fc.oneof(
  fc.record({ k: fc.constant("step" as const), who: fc.integer({ min: 0, max: 7 }), place: fc.option(fc.integer({ min: 0, max: 4 }), { nil: undefined }) }),
  fc.record({ k: fc.constant("leave" as const), who: fc.integer({ min: 0, max: 7 }) }),
  fc.record({ k: fc.constant("wait" as const), ms: fc.integer({ min: 0, max: 15_000 }) }),
  fc.record({ k: fc.constant("beat" as const), who: fc.integer({ min: 0, max: 7 }) }),
  fc.record({ k: fc.constant("look" as const), who: fc.integer({ min: 0, max: 7 }) }),
);

describe("H2: one place per person, at most one holder per place (requirements 23.6, 23.7)", () => {
  it("over any sequence of steps, leaves, heartbeats and clock steps", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(cmd, { maxLength: 25 }), async (cmds) => {
        const { contest, clock } = make();
        let n = 0;
        for (const c of cmds) {
          if (c.k === "step") await step(contest, `p${c.who}`, `k${n++}`, c.place);
          else if (c.k === "leave") await contest.leave({ me: `p${c.who}` });
          else if (c.k === "beat") await contest.beat({ me: `p${c.who}` });
          else if (c.k === "wait") clock.advance(c.ms);
          else await contest.state({ me: `p${c.who}` });
          const s = await read(contest, "viewer");
          // each place has at most one holder: it is either the house or one named person
          const mineBy = new Map<string, number>();
          for (const who of [0, 1, 2, 3, 4, 5, 6, 7]) {
            const sv = await read(contest, `p${who}`);
            const held = sv.places.filter((p) => p.mine).length;
            expect(held).toBeLessThanOrEqual(1);
            if (held === 1) mineBy.set(`p${who}`, sv.places.findIndex((p) => p.mine));
          }
          // no place is mine for two people
          const spots = [...mineBy.values()];
          expect(new Set(spots).size).toBe(spots.length);
          expect(s.places.length).toBe(5);
        }
      }),
      { numRuns: runs },
    );
  });

  it("a step by someone who already holds a place changes nothing", async () => {
    const { contest } = make();
    const a = (await step(contest, "ann", "k1", 2)).body as { result: string; place: number; fence: number };
    expect(a).toMatchObject({ result: "placed", place: 2 });
    const b = (await step(contest, "ann", "k2", 4)).body as { result: string; place: number; fence: number };
    expect(b).toMatchObject({ result: "already", place: 2, fence: a.fence });
    const s = await read(contest, "ann");
    expect(s.places.filter((p) => p.mine).length).toBe(1);
    expect(s.places[4]!.house).toBe(true);
  });

  it("two people asking for the same place: one is placed, the other is told it is taken and offered a free one (23.6)", async () => {
    const { contest } = make();
    const both = await Promise.all([step(contest, "ann", "k1", 1), step(contest, "bob", "k2", 1)]);
    const results = both.map((r) => (r.body as { result: string }).result).sort();
    expect(results).toEqual(["placed", "taken"]);
    const taken = both.map((r) => r.body as { result: string; offered?: number }).find((b) => b.result === "taken")!;
    expect(taken.offered).not.toBe(1);
    expect(typeof taken.offered).toBe("number");
  });

  it("with a full stage the answer is `full`", async () => {
    const { contest } = make();
    for (let i = 0; i < 5; i++) await step(contest, `p${i}`, `k${i}`);
    expect((await step(contest, "late", "kx")).body).toEqual({ result: "full" });
  });
});

describe("H3: the lease (requirements 23.9, 23.10)", () => {
  it("a place with no heartbeat for the lease goes back to the house at the next look, and a heartbeat renews it", async () => {
    const { contest, clock } = make();
    await step(contest, "ann", "k1", 0, "Ann");
    await step(contest, "bob", "k2", 1, "Bob");
    clock.advance(LEASE_MS - 1000);
    await contest.beat({ me: "ann" });
    clock.advance(2000);
    const s = await read(contest, "viewer");
    expect(s.places[0]!.house).toBe(false);
    expect(s.places[1]!.house).toBe(true);
    clock.advance(LEASE_MS);
    expect((await read(contest, "viewer")).places[0]!.house).toBe(true);
  });

  it("a fresh object gives a holder one lease from the first look", async () => {
    const clock = fakeClock();
    const storage = memoryStorage();
    const first = createContest({ storage, now: clock.now, id: "abcd1234" });
    await step(first, "ann", "k1", 3);
    // the object is evicted and made again over the same storage: its memory (the heartbeats) is gone
    clock.advance(60_000);
    const again = createContest({ storage, now: clock.now, id: "abcd1234" });
    expect((await read(again, "viewer")).places[3]!.house).toBe(false);
    clock.advance(LEASE_MS - 1);
    expect((await read(again, "viewer")).places[3]!.house).toBe(false);
    clock.advance(2);
    expect((await read(again, "viewer")).places[3]!.house).toBe(true);
  });

  it("a person who leaves frees the place at once, and may step on again", async () => {
    const { contest } = make();
    await step(contest, "ann", "k1", 0);
    expect((await contest.leave({ me: "ann" })).body).toEqual({ left: true });
    expect((await read(contest, "ann")).places[0]!.house).toBe(true);
    expect(((await step(contest, "ann", "k2", 0)).body as { result: string }).result).toBe("placed");
  });

  it("a heartbeat from someone who holds nothing says so", async () => {
    const { contest } = make();
    expect(((await contest.beat({ me: "ghost" })).body as { held: boolean }).held).toBe(false);
  });
});

describe("H4: the fence in a contest (requirements 23.12)", () => {
  it("changes when the entrant changes and not for heartbeats or looks", async () => {
    const { contest } = make();
    const f0 = (await read(contest, "v")).places[0]!.fence;
    await contest.beat({ me: "v" });
    expect((await read(contest, "v")).places[0]!.fence).toBe(f0);
    await step(contest, "ann", "k1", 0);
    const f1 = (await read(contest, "v")).places[0]!.fence;
    expect(f1).toBeGreaterThan(f0);
    await contest.beat({ me: "ann" });
    await read(contest, "v");
    expect((await read(contest, "v")).places[0]!.fence).toBe(f1);
    await contest.leave({ me: "ann" });
    expect((await read(contest, "v")).places[0]!.fence).toBeGreaterThan(f1);
  });
});

describe("H6: contests are apart (requirements 23.4)", () => {
  it("a step, a leave and a seat in one contest change nothing in another", async () => {
    const a = make("aaaa1111");
    const b = make("bbbb2222");
    const before = JSON.stringify([...b.storage.kv.list()]);
    await step(a.contest, "ann", "k1", 0);
    await a.contest.join({ me: "bob", role: "seat", name: "Bob" });
    await a.contest.leave({ me: "ann" });
    expect(JSON.stringify([...b.storage.kv.list()])).toBe(before);
    const s = await read(b.contest, "ann");
    expect(s.places.every((p) => p.house)).toBe(true);
    expect(s.audience).toEqual([]);
  });
});

describe("the audience and the record (requirements 23.13, 23.37)", () => {
  it("lists seated people by name, drops the ones not seen for 30 seconds, and keeps at most 30 lines of record without ids", async () => {
    const { contest, clock } = make();
    await contest.join({ me: "idbob12345", role: "seat", name: "Bob" });
    await contest.join({ me: "idcy123456", role: "seat", name: "Cy" });
    expect((await read(contest, "idbob12345")).audience.map((a) => a.name).sort()).toEqual(["Bob", "Cy"]);
    clock.advance(31_000);
    expect((await read(contest, "idbob12345")).audience.map((a) => a.name)).toEqual(["Bob"]);
    for (let i = 0; i < 50; i++) await step(contest, `p${i}`, `k${i}`, 0, `Name${i}`);
    const s = await read(contest, "idbob12345");
    expect(s.record.length).toBeLessThanOrEqual(30);
    expect(JSON.stringify(s.record)).not.toContain("idbob12345");
  });

  it("a state request writes nothing to storage", async () => {
    const { contest, storage } = make();
    await read(contest, "ann");
    const before = JSON.stringify([...storage.kv.list()]);
    await read(contest, "bob");
    await read(contest, "ann");
    expect(JSON.stringify([...storage.kv.list()])).toBe(before);
  });
});
