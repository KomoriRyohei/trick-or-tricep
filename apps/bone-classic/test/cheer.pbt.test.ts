import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createContest, type Contest } from "../src/game/contest.ts";
import { memoryStorage } from "../src/game/storage.ts";
import { COOLDOWN_MS } from "../src/shared/contest.ts";
import { CALL_MS, GRACE_MS, INTRO_MS, ROUND_MS } from "../src/shared/round.ts";
import { fakeClock } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 25);
const BASE = 1_700_000_000_000;
const CALL = "Nice wings! I can see the sky through your back! Hollow bones, zero percent body!";

interface Slot {
  place: number;
  fence: number;
  house: boolean;
  name: string;
}
interface Body {
  places: Slot[];
  round: null | { n: number; start: number; intro: boolean; introStep: number | null; poses: { id: string; name: string }[]; running: boolean; call: number; phase: string; cheers: { seq: number; name: string; text: string; place: number; total?: number }[]; calls: { call: number; places: { place: number; pose: number; poseStaged: boolean; cheer: number }[] }[]; placing?: { place: number; name: string; house: boolean; real: number; staged: number; total: number }[]; lean: number | null };
  record: { text: string }[];
}

async function hall() {
  const clock = fakeClock();
  const storage = memoryStorage();
  const contest = createContest({ storage, now: clock.now, id: "abcd1234" });
  await contest.step({ me: "ann", key: "ka", kind: "mummy", name: "Ann", place: 0 });
  await contest.join({ me: "bob", role: "seat", name: "Bob" });
  await contest.join({ me: "cy", role: "seat", name: "Cy" });
  /** Time passes and Ann's phone keeps beating every 5 seconds, so that her place stays hers (the lease is 10 seconds). */
  const tick = async (ms: number): Promise<void> => {
    let left = ms;
    while (left > 0) {
      const d = Math.min(5000, left);
      clock.advance(d);
      left -= d;
      await contest.beat({ me: "ann" });
    }
  };
  return { contest, clock, storage, tick };
}
const read = async (c: Contest, me: string): Promise<Body> => (await c.state({ me })).body as Body;
const cheer = (c: Contest, me: string, key: string, place: number, fence: number, text = CALL, loud = 70) => c.cheer({ me, key, place, fence, text, loud, typed: true });
const fenceOf = async (c: Contest, place: number): Promise<number> => (await read(c, "bob")).places[place]!.fence;

describe("a round (requirements 23.19)", () => {
  it("starts for someone who has joined, once; a second start answers the running one; someone who only looked may not start", async () => {
    const { contest, clock } = await hall();
    expect((await contest.start({ me: "stranger" })).status).toBe(403);
    const a = (await contest.start({ me: "bob" })).body as { started: boolean; round: { n: number; start: number } };
    expect(a.started).toBe(true);
    // the first pose starts after the number call, not when the button is pressed (25.14)
    expect(a.round.start).toBe(clock.now() + INTRO_MS);
    clock.advance(1000);
    const b = (await contest.start({ me: "cy" })).body as { started: boolean; round: { n: number; start: number } };
    expect(b).toEqual({ started: false, round: a.round });
    // still running after the number call and the whole round; over from the first pose's start + 45 seconds
    clock.advance(INTRO_MS + ROUND_MS - 1000 - 1);
    expect(((await contest.start({ me: "cy" })).body as { started: boolean }).started).toBe(false);
    clock.advance(1);
    const c = (await contest.start({ me: "cy" })).body as { started: boolean; round: { n: number } };
    expect(c.started).toBe(true);
    expect(c.round.n).toBe(a.round.n + 1);
  });

  it("is the same round on every phone: one clock, three fixed calls in the order of a real contest, the number call in the state of both", async () => {
    const { contest } = await hall();
    await contest.start({ me: "bob" });
    const a = await read(contest, "ann");
    const b = await read(contest, "bob");
    expect(a.round).toEqual(b.round);
    expect(a.round!.running).toBe(true);
    expect(a.round!.intro).toBe(true);
    expect(a.round!.introStep).toBe(0);
    expect(a.round!.poses.map((p) => p.name)).toEqual(["Front double biceps", "Back double biceps", "Posedown"]);
    expect(a.round!.poses.map((p) => p.id)).toEqual(["front-double-biceps", "back-double-biceps", "posedown"]);
  });

  it("R1: no cheer and no pose score is taken during the number call; both are taken from the first pose on", async () => {
    const { contest, clock, tick } = await hall();
    await contest.start({ me: "bob" });
    const fence = await fenceOf(contest, 0);
    await tick(INTRO_MS - 1);
    const early = await cheer(contest, "bob", "k0", 0, fence);
    expect(early.status).toBe(409);
    expect(early.body).toMatchObject({ refused: true, reason: "no-round" });
    await contest.beat({ me: "ann", pose: 99 });
    const mid = await read(contest, "bob");
    expect(mid.round!.intro).toBe(true);
    expect(mid.round!.introStep).toBe(1);
    expect(mid.round!.cheers).toEqual([]);
    clock.advance(1);
    const first = await cheer(contest, "bob", "k1", 0, fence);
    expect(first.status).toBe(200);
    expect((await read(contest, "bob")).round!.intro).toBe(false);
    // the pose score sent in the number call was not kept: Ann's total after the round is the cheers only
    await tick(ROUND_MS);
    const ann = (await read(contest, "bob")).round!.placing!.find((p) => p.place === 0)!;
    expect(ann.real).toBe((first.body as { total: number }).total);
  });
});

describe("H9: a cheer is counted once, goes to its place, and only in the window (requirements 23.27)", () => {
  it("a resend with the same key is judged once and counted once, and gets the first answer", async () => {
    const { contest, clock, tick } = await hall();
    await contest.start({ me: "bob" });
    await tick(INTRO_MS + 2000);
    const fence = await fenceOf(contest, 0);
    const first = (await cheer(contest, "bob", "k1", 0, fence)).body as { shown: boolean; total: number };
    expect(first.shown).toBe(true);
    clock.advance(1000);
    const again = (await cheer(contest, "bob", "k1", 0, fence)).body;
    expect(again).toEqual(first);
    const s = await read(contest, "bob");
    expect(s.round!.cheers.filter((c) => c.place === 0).length).toBe(1);
  });

  it("a cheer for a place whose entrant changed since it was aimed is refused as stale, and nothing is counted", async () => {
    const { contest, tick } = await hall();
    await contest.start({ me: "bob" });
    await tick(INTRO_MS + 2000);
    const fence = await fenceOf(contest, 0);
    await contest.leave({ me: "ann" });
    const r = await cheer(contest, "bob", "k1", 0, fence);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ refused: true, reason: "stale" });
    expect((await read(contest, "bob")).round!.cheers).toEqual([]);
  });

  it("is refused with no round, and after the round and its two seconds of grace", async () => {
    const { contest, clock, tick } = await hall();
    const fence = await fenceOf(contest, 0);
    expect((await cheer(contest, "bob", "k0", 0, fence)).body).toMatchObject({ refused: true, reason: "no-round" });
    await contest.start({ me: "bob" });
    // the window is the number call's end to the round's end and two seconds of grace: not before, not after
    await tick(INTRO_MS - 1);
    expect((await cheer(contest, "bob", "k00", 0, fence)).body).toMatchObject({ refused: true, reason: "no-round" });
    await tick(1 + ROUND_MS + GRACE_MS - 1);
    expect((await cheer(contest, "bob", "k1", 0, fence)).status).toBe(200);
    clock.advance(10_000);
    expect((await cheer(contest, "cy", "k2", 0, fence)).body).toMatchObject({ refused: true, reason: "no-round" });
  });

  it("a cheer for a house entrant does not add to the person next to it", async () => {
    const { contest, tick } = await hall();
    await contest.start({ me: "bob" });
    await tick(INTRO_MS + 2000);
    const house = (await read(contest, "bob")).places.find((p) => p.house)!;
    await cheer(contest, "cy", "k1", house.place, house.fence);
    await tick(ROUND_MS);
    const s = await read(contest, "bob");
    const ann = s.round!.placing!.find((p) => p.place === 0)!;
    expect(ann.real).toBe(0);
  });
});

describe("H10: the cool-down is the server's (requirements 23.26)", () => {
  it("whatever the times and keys the client sends, two cheers of one seat less than 6 seconds apart never both pass", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.integer({ min: 0, max: 9000 }), { minLength: 2, maxLength: 12 }), async (gaps) => {
        const { contest, clock, tick } = await hall();
        await contest.start({ me: "bob" });
        const fence = await fenceOf(contest, 0);
        // the number call first: cheers are taken from the first pose on
        await tick(INTRO_MS);
        let lastPassed: number | null = null;
        let n = 0;
        for (const gap of gaps) {
          await tick(gap);
          if (clock.now() - BASE - INTRO_MS > ROUND_MS) break;
          const r = await cheer(contest, "bob", `k${n++}`, 0, fence);
          const passed = r.status === 200;
          if (passed) {
            if (lastPassed !== null) expect(clock.now() - lastPassed).toBeGreaterThanOrEqual(COOLDOWN_MS);
            lastPassed = clock.now();
          } else expect(r.body).toMatchObject({ refused: true, reason: "cooldown" });
        }
      }),
      { numRuns: runs },
    );
  });

  it("another seat is not held by it", async () => {
    const { contest, tick } = await hall();
    await contest.start({ me: "bob" });
    await tick(INTRO_MS + 1000);
    const fence = await fenceOf(contest, 0);
    expect((await cheer(contest, "bob", "k1", 0, fence)).status).toBe(200);
    expect((await cheer(contest, "cy", "k2", 0, fence)).status).toBe(200);
    expect((await cheer(contest, "bob", "k3", 0, fence)).status).toBe(429);
  });
});

describe("H11: what is hidden stays hidden (requirements 23.28)", () => {
  const hidden = ["you are a fatso", "", "!!!", "uh"];
  it("a moderated cheer, one with no words and one that is not a call are answered to the shouter alone, and appear nowhere", async () => {
    for (const text of hidden) {
      const { contest, storage, tick } = await hall();
      await contest.start({ me: "bob" });
      await tick(INTRO_MS + 2000);
      const fence = await fenceOf(contest, 0);
      const r = (await cheer(contest, "bob", "k1", 0, fence, text)).body as { shown: boolean; total: number };
      expect(r.shown).toBe(false);
      expect(r.total).toBe(0);
      const s = await read(contest, "cy");
      expect(s.round!.cheers).toEqual([]);
      const everything = JSON.stringify([...storage.kv.list()]) + JSON.stringify(s);
      if (text.trim().length > 3) expect(everything).not.toContain(text);
    }
  });

  it("a shown cheer is seen by everyone in the contest, with the shouter's name, and the number only once the scores are held up", async () => {
    const { contest, clock, tick } = await hall();
    await contest.start({ me: "bob" });
    await tick(INTRO_MS + 2000);
    const fence = await fenceOf(contest, 0);
    await cheer(contest, "bob", "k1", 0, fence);
    for (const who of ["ann", "cy", "bob"]) {
      const c = (await read(contest, who)).round!.cheers;
      expect(c).toHaveLength(1);
      expect(c[0]).toMatchObject({ name: "Bob", place: 0 });
      expect(c[0]!.total).toBeUndefined();
    }
    clock.advance(10_000);
    const later = (await read(contest, "ann")).round!.cheers[0]!;
    expect(typeof later.total).toBe("number");
  });
});

describe("H12: the scores (requirements 23.30)", () => {
  it("a person's total is exactly the sum of their real pose scores and the cheers they received; the house has only staged numbers", async () => {
    const { contest, tick } = await hall();
    await contest.start({ me: "bob" });
    // call 0 (the front double biceps, after the number call): a real pose score from Ann's phone, taken in the hold; the best of the call is kept
    await tick(INTRO_MS + 3000);
    await contest.beat({ me: "ann", pose: 40 });
    await contest.beat({ me: "ann", pose: 77 });
    await contest.beat({ me: "ann", pose: 50 });
    const fence = await fenceOf(contest, 0);
    const r1 = (await cheer(contest, "bob", "k1", 0, fence)).body as { shown: boolean; total: number };
    expect(r1.shown).toBe(true);
    await tick(CALL_MS);
    // call 1: a pose score and a second cheer from another seat
    await contest.beat({ me: "ann", pose: 60 });
    const r2 = (await cheer(contest, "cy", "k2", 0, fence)).body as { shown: boolean; total: number };
    await tick(CALL_MS);
    // call 2: no pose score at all (a camera that stopped): staged, and said so
    await tick(CALL_MS);
    const s = await read(contest, "bob");
    expect(s.round!.running).toBe(false);
    const ann = s.round!.placing!.find((p) => p.place === 0)!;
    expect(ann.real).toBe(77 + 60 + r1.total + r2.total);
    expect(ann.staged).toBeGreaterThan(0);
    expect(ann.total).toBe(ann.real + ann.staged);
    const house = s.round!.placing!.filter((p) => p.house);
    expect(house).toHaveLength(4);
    for (const h of house) {
      expect(h.real).toBe(0);
      expect(h.staged).toBeGreaterThan(0);
    }
    expect(s.round!.placing!.map((p) => p.place).sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it("nothing staged is stored: the numbers in storage are the real ones, and the placing says which are staged", async () => {
    const { contest, clock, storage } = await hall();
    await contest.start({ me: "bob" });
    clock.advance(INTRO_MS + ROUND_MS + 100);
    const s = await read(contest, "bob");
    const staged = s.round!.placing!.map((p) => p.staged);
    expect(staged.every((n) => n > 0)).toBe(true);
    const rows = [...storage.kv.list<unknown>()].filter(([k]) => k.startsWith("final:") || k.startsWith("ps:") || k.startsWith("ch:"));
    const text = JSON.stringify(rows);
    for (const n of staged) expect(text).not.toContain(`"staged":${n}`);
    // the frozen placing holds only whether a number was staged, never the number
    for (const [, v] of rows) expect(Object.keys(v as object)).not.toContain("total");
  });

  it("a pose score outside the hold or from someone who holds no place is ignored", async () => {
    const { contest, clock, tick } = await hall();
    await contest.start({ me: "bob" });
    await contest.beat({ me: "bob", pose: 90 });
    // in the number call a pose score is ignored too (nothing is called yet)
    clock.advance(5000);
    await contest.beat({ me: "ann", pose: 95 });
    clock.advance(5000);
    await contest.beat({ me: "ann" });
    // 11 seconds into the first call (the number call is 7 seconds): the hold is over
    clock.advance(INTRO_MS + 11_000 - 10_000);
    await contest.beat({ me: "ann", pose: 90 });
    await tick(ROUND_MS);
    const ann = (await read(contest, "bob")).round!.placing!.find((p) => p.place === 0)!;
    expect(ann.real).toBe(0);
  });

  it("R3: the placing is in the state from the end of the round (the page announces it one place at a time)", async () => {
    const { contest, tick } = await hall();
    await contest.start({ me: "bob" });
    await tick(INTRO_MS + ROUND_MS - 1);
    expect((await read(contest, "bob")).round!.placing).toBeUndefined();
    await tick(1);
    expect((await read(contest, "bob")).round!.placing).toHaveLength(5);
  });
});
