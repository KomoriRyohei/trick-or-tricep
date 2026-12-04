import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { HOLD_MS } from "../src/game/mic.ts";
import { fakeAi, fakeClock, makeArena, shoutAs, splitTotal, stateOf, takeAndShout, takeMic, uid } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 100);
const dump = (storage: ReturnType<typeof makeArena>["storage"]): string => JSON.stringify([...storage.kv.list()]);

describe("P9 (B3): a late or stale shout is never scored and never moves the belt", () => {
  it("is refused when it arrives at or after the end of the hold, with the line in the record", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: HOLD_MS, max: 120_000 }), async (late) => {
        const ai = fakeAi();
        const { arena, clock } = makeArena({ ai: ai.run });
        const { seat, got } = await takeMic(arena, "ann");
        const fence = got.body.fence as number;
        clock.advance(late);
        const out = await shoutAs(arena, { seat, fence, text: "s60", loud: 100 });
        expect(out.status).toBe(409);
        expect(out.body).toMatchObject({ refused: true, reason: "stale" });
        expect(ai.calls).toHaveLength(0);
        const s = await stateOf(arena);
        expect(s.belt.score).toBe(0);
        expect(s.belt.version).toBe(0);
        expect(s.record[0].text).toBe(`refused: the microphone had moved on (fence ${fence} is stale)`);
      }),
      { numRuns: runs },
    );
  });

  it("is accepted at any time inside the hold", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: HOLD_MS - 1 }), async (early) => {
        const { arena, clock } = makeArena({ ai: fakeAi().run });
        const { seat, got } = await takeMic(arena, "ann");
        clock.advance(early);
        const out = await shoutAs(arena, { seat, fence: got.body.fence as number, text: "s20" });
        expect(out.status).toBe(200);
        expect(out.body.total).toBe(20);
      }),
      { numRuns: runs },
    );
  });

  it("is refused with a stale fence, with another seat's fence, or by someone who never held the microphone", async () => {
    const ai = fakeAi();
    const { arena } = makeArena({ ai: ai.run });
    const a = await takeMic(arena, "ann");
    const fence = a.got.body.fence as number;
    for (const bad of [{ seat: a.seat, fence: fence - 1 }, { seat: a.seat, fence: fence + 1 }, { seat: "someone-else", fence }]) {
      const out = await shoutAs(arena, { ...bad, text: "s50" });
      expect(out.status).toBe(409);
    }
    expect(ai.calls).toHaveLength(0);
    expect((await stateOf(arena)).belt.score).toBe(0);
  });

  it("a hold that moved to the next in line refuses the first one's late shout, and takes the next one's", async () => {
    const ai = fakeAi();
    const { arena, clock } = makeArena({ ai: ai.run });
    const a = await takeMic(arena, "ann");
    const b = await takeMic(arena, "bob");
    expect(b.got.body.result).toBe("queued");
    clock.advance(HOLD_MS);
    const late = await shoutAs(arena, { seat: a.seat, fence: a.got.body.fence as number, text: "s70" });
    expect(late.status).toBe(409);
    const again = await arena.take({ me: "bob", seat: b.seat, key: uid(), name: "Bob" });
    expect(again.body).toMatchObject({ result: "received", fence: (a.got.body.fence as number) + 1 });
    const ok = await shoutAs(arena, { me: "bob", seat: b.seat, fence: (a.got.body.fence as number) + 1, text: "s10" });
    expect(ok.status).toBe(200);
  });
});

describe("P10 (B1): the belt never goes down and changes hands only on a strictly higher score", () => {
  it("over any sequence of shouts", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.record({ n: fc.integer({ min: 0, max: 70 }), loud: fc.integer({ min: 0, max: 100 }) }), { minLength: 1, maxLength: 12 }), async (shouts) => {
        const { arena, clock } = makeArena({ ai: fakeAi().run });
        let best = 0;
        let version = 0;
        for (const [i, s] of shouts.entries()) {
          const before = await stateOf(arena);
          const out = await takeAndShout(arena, `s${s.n}`, { me: i % 2 ? "bob" : "ann", loud: s.loud, name: `P${i}` });
          expect(out.status).toBe(200);
          const total = out.body.total as number;
          expect(total).toBe(Math.min(70, s.n) + Math.floor((s.loud * 30) / 100));
          const after = await stateOf(arena);
          expect(after.belt.score).toBeGreaterThanOrEqual(before.belt.score);
          const moved = total > best;
          expect(out.body.took).toBe(moved);
          expect(after.belt.version).toBe(moved ? version + 1 : version);
          expect(after.belt.score).toBe(moved ? total : best);
          if (moved) {
            best = total;
            version += 1;
            expect(after.belt.name).toBe(`P${i}`);
          }
          clock.advance(50);
        }
      }),
      { numRuns: Math.min(runs, 60) },
    );
  });

  it("an equal score does not take the belt, and a champion can beat their own score", async () => {
    const { arena } = makeArena({ ai: fakeAi().run });
    const first = await takeAndShout(arena, "s40", { me: "ann", name: "Ann" });
    expect(first.body).toMatchObject({ took: true, total: 40 });
    const tie = await takeAndShout(arena, "s40", { me: "bob", name: "Bob" });
    expect(tie.body).toMatchObject({ took: false, beltScore: 40 });
    const own = await takeAndShout(arena, "s41", { me: "ann", name: "Ann" });
    expect(own.body).toMatchObject({ took: true, total: 41, previous: 40 });
    const s = await stateOf(arena, "ann");
    expect(s.belt).toMatchObject({ score: 41, name: "Ann", mine: true, version: 2 });
    expect((await stateOf(arena, "bob")).belt.mine).toBe(false);
  });

  it("the belt starts with the house skeleton at 0, and a shout that scores 0 does not take it", async () => {
    const { arena } = makeArena({ ai: fakeAi().run });
    expect((await stateOf(arena)).belt).toMatchObject({ score: 0, name: "The house skeleton", version: 0 });
    const out = await takeAndShout(arena, "s0");
    expect(out.body).toMatchObject({ total: 0, took: false });
  });
});

describe("P14: the hall entry is written with the handover", () => {
  it("lists past champions newest first with their name, score and shout, and never the current one", async () => {
    const { arena, clock } = makeArena({ ai: fakeAi().run });
    for (const [n, name] of [[10, "One"], [20, "Two"], [30, "Three"]] as const) {
      await takeAndShout(arena, `s${n}`, { name, me: name.toLowerCase() });
      clock.advance(10);
    }
    const s = await stateOf(arena);
    expect(s.belt).toMatchObject({ name: "Three", score: 30, shout: "s30" });
    expect(s.hall.map((h: { name: string; score: number }) => [h.name, h.score])).toEqual([["Two", 20], ["One", 10]]);
    expect(s.hall[0]).toMatchObject({ shout: "s20" });
    expect(typeof s.hall[0].at).toBe("number");
  });
});

describe("P11 (B4): a resend of the same shout is judged once and counted once", () => {
  it("any number of resends, in sequence or at once, get the first answer, with one judgement and one belt change", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 6 }), fc.boolean(), fc.integer({ min: 0, max: 20_000 }), async (times, together, wait) => {
        const ai = fakeAi();
        const { arena, clock } = makeArena({ ai: ai.run });
        const { seat, got } = await takeMic(arena, "ann");
        const body = { me: "ann", seat, key: "the-same-key", fence: got.body.fence as number, text: "s33", loud: 40, name: "Ann" };
        const answers = [];
        if (together) answers.push(...(await Promise.all(Array.from({ length: times }, () => arena.shout(body)))));
        else for (let i = 0; i < times; i++) answers.push(await arena.shout(body));
        // after the hold is over a resend still gets the first answer, and is not "late"
        clock.advance(wait);
        answers.push(await arena.shout(body));
        for (const a of answers) {
          expect(a.status).toBe(200);
          expect(a.body).toEqual(answers[0]!.body);
        }
        expect(ai.calls).toHaveLength(1);
        const s = await stateOf(arena);
        expect(s.belt.version).toBe(1);
        expect(s.record.filter((r: { text: string }) => r.text.startsWith("attempt:"))).toHaveLength(1);
      }),
      { numRuns: Math.min(runs, 60) },
    );
  });

  it("the same text under a new key is a new shout (the cache saves the model call, not the attempt)", async () => {
    const ai = fakeAi();
    const { arena } = makeArena({ ai: ai.run });
    const a = await takeAndShout(arena, "s30");
    const b = await takeAndShout(arena, "s30");
    expect(ai.calls).toHaveLength(1);
    expect(a.body.judge).toBe("ai");
    expect(b.body.judge).toBe("ai");
    expect(b.body.took).toBe(false);
  });
});

describe("P5 (B5): nothing that failed moderation is stored or shown", () => {
  it("a shout on the word list scores 0, goes to no judge, and leaves no trace of its words anywhere", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("you absolute fatso", "f u c k you", "so UGLY"), fc.integer({ min: 0, max: 100 }), async (text, loud) => {
        const ai = fakeAi();
        const { arena, storage } = makeArena({ ai: ai.run });
        const out = await takeAndShout(arena, text, { loud });
        expect(out.body).toMatchObject({ total: 0, moderated: true, shown: false, comment: "", took: false });
        expect(ai.calls).toHaveLength(0);
        const everything = dump(storage) + JSON.stringify(await stateOf(arena)) + JSON.stringify(out.body);
        for (const piece of ["fatso", "f u c k", "UGLY", "ugly", "absolute"]) expect(everything).not.toContain(piece);
      }),
      { numRuns: 30 },
    );
  });

  it("a shout the model moderates is not shown, not cached and not stored", async () => {
    const ai = fakeAi(() => ({ response: { moderation: "blocked", category: "vulgar", bite: 40, form: 10, fit: 5, comment: "a rude comment" } }));
    const { arena, storage } = makeArena({ ai: ai.run });
    const out = await takeAndShout(arena, "a quiet little sentence", { loud: 90 });
    expect(out.body).toMatchObject({ total: 0, moderated: true, shown: false, comment: "" });
    const everything = dump(storage) + JSON.stringify(await stateOf(arena)) + JSON.stringify(out.body);
    expect(everything).not.toContain("quiet little sentence");
    expect(everything).not.toContain("rude comment");
    expect(storage.kv.get("meta:jcn")).toBeUndefined();
    expect((await stateOf(arena)).belt.score).toBe(0);
  });

  it("a name on the word list becomes Skeleton #<number>", async () => {
    const { arena } = makeArena({ ai: fakeAi().run });
    const out = await takeAndShout(arena, "s30", { me: "zed", name: "Fatso" });
    expect(out.body.name).toMatch(/^Skeleton #\d+$/);
    expect((await stateOf(arena)).belt.name).toMatch(/^Skeleton #\d+$/);
  });
});

describe("P3 and P4 through the arena: the model cannot break the score", () => {
  it("absurd model numbers and a huge loudness never pass 45, 15, 10, 30 or 100", async () => {
    await fc.assert(
      fc.asyncProperty(fc.double(), fc.double(), fc.double(), fc.double(), async (bite, form, fit, loud) => {
        const { arena } = makeArena({ ai: fakeAi(() => ({ moderation: "ok", bite, form, fit, comment: "x" })).run });
        const out = await takeAndShout(arena, "Abs? That's a xylophone!", { loud });
        expect(out.status).toBe(200);
        const p = out.body.parts as { bite: number; form: number; fit: number; volume: number };
        expect(p.bite).toBeLessThanOrEqual(45);
        expect(p.form).toBeLessThanOrEqual(15);
        expect(p.fit).toBeLessThanOrEqual(10);
        expect(p.volume).toBeLessThanOrEqual(30);
        expect(out.body.total).toBeLessThanOrEqual(100);
        expect(out.body.total).toBe(p.bite + p.form + p.fit + p.volume);
      }),
      { numRuns: Math.min(runs, 60) },
    );
  });

  it("a model that fails, or answers rubbish, gives the house judge's score and says so; after two failures it is not asked for a minute", async () => {
    let ask = 0;
    const ai = async () => {
      ask += 1;
      throw new Error("model down");
    };
    const { arena, clock } = makeArena({ ai });
    const a = await takeAndShout(arena, "Abs? That's a xylophone!");
    const b = await takeAndShout(arena, "Abs? That's a xylophone again!");
    expect(a.body.judge).toBe("house");
    expect(b.body.judge).toBe("house");
    expect(ask).toBe(2);
    await takeAndShout(arena, "Abs? That's a third xylophone!");
    expect(ask).toBe(2);
    clock.advance(61_000);
    await takeAndShout(arena, "Abs? That's a fourth xylophone!");
    expect(ask).toBe(3);
    const rubbish = makeArena({ ai: fakeAi(() => "I am sorry, I cannot do that").run });
    expect((await takeAndShout(rubbish.arena, "Abs? That's a xylophone!")).body.judge).toBe("house");
  });

  it("an error that mentions the allocation pauses the AI until the next 00:00 UTC", async () => {
    let ask = 0;
    const clock = fakeClock(Date.UTC(2026, 11, 4, 12, 0, 0));
    const { arena } = makeArena({
      clock,
      ai: async () => {
        ask += 1;
        throw new Error("daily neurons limit reached");
      },
    });
    await takeAndShout(arena, "one");
    await takeAndShout(arena, "two");
    expect(ask).toBe(1);
    clock.set(Date.UTC(2026, 11, 5, 0, 0, 1));
    await takeAndShout(arena, "three");
    expect(ask).toBe(2);
  });

  it("stops asking the model after the daily cap of the arena, and starts again the next UTC day", async () => {
    const ai = fakeAi();
    const clock = fakeClock(Date.UTC(2026, 11, 4, 9, 0, 0));
    const { arena } = makeArena({ ai: ai.run, aiDailyCap: 3, clock });
    for (let i = 0; i < 6; i++) await takeAndShout(arena, `s${i + 1}0 distinct ${i}`);
    expect(ai.calls).toHaveLength(3);
    clock.set(Date.UTC(2026, 11, 5, 9, 0, 0));
    await takeAndShout(arena, "s11 a new day");
    expect(ai.calls).toHaveLength(4);
  });
});

describe("shouts that did not become words", () => {
  it("score 0 with no judge and no belt, and are still released and recorded", async () => {
    const ai = fakeAi();
    const { arena } = makeArena({ ai: ai.run });
    const out = await takeAndShout(arena, " ?! ", { loud: 100 });
    expect(out.body).toMatchObject({ total: 0, empty: true, took: false });
    expect(ai.calls).toHaveLength(0);
    const s = await stateOf(arena);
    expect(s.mic.state).toBe("free");
    expect(s.record.some((r: { text: string }) => r.text.startsWith("attempt: no words came out"))).toBe(true);
  });
});

describe("the microphone through the arena", () => {
  it("shows the queue, hands over at the end of the hold by the alarm, and sets the alarm to the end of the hold", async () => {
    const { arena, clock, storage } = makeArena({ ai: fakeAi().run });
    const a = await takeMic(arena, "ann");
    const b = await takeMic(arena, "bob");
    const c = await takeMic(arena, "cat");
    expect(b.got.body).toMatchObject({ result: "queued", position: 1 });
    expect(c.got.body).toMatchObject({ result: "queued", position: 2 });
    expect(storage.alarm).toBe(clock.now() + HOLD_MS);
    const s = await stateOf(arena, "viewer");
    expect(s.mic).toMatchObject({ state: "held", waiting: 2, holder: "ann" });
    clock.advance(HOLD_MS);
    await arena.alarm();
    const after = await stateOf(arena, "bob", b.seat);
    expect(after.mic).toMatchObject({ state: "delivered", myTurn: true, waiting: 1 });
    expect(storage.alarm).toBe(clock.now() + 8000);
    expect(after.record.map((r: { text: string }) => r.text).join("\n")).toMatch(/expire: the hold of ann ran out \(fence 1\)/);
    const took = await arena.take({ me: "bob", seat: b.seat, key: uid(), name: "bob" });
    expect(took.body).toMatchObject({ result: "received", fence: (a.got.body.fence as number) + 1 });
  });

  it("releases the microphone as soon as a shout is accepted, so the next in line does not wait", async () => {
    const { arena } = makeArena({ ai: fakeAi().run });
    const a = await takeMic(arena, "ann");
    await takeMic(arena, "bob");
    await shoutAs(arena, { seat: a.seat, fence: a.got.body.fence as number, text: "s10" });
    const s = await stateOf(arena);
    expect(s.mic.state).toBe("delivered");
    expect(s.mic.waiting).toBe(0);
  });

  it("the person who just spoke can speak again with a new seat", async () => {
    const { arena } = makeArena({ ai: fakeAi().run });
    expect((await takeAndShout(arena, "s10", { me: "ann" })).status).toBe(200);
    expect((await takeAndShout(arena, "s20", { me: "ann" })).body).toMatchObject({ took: true });
  });

  it("the record shows claim, attempt and belt lines with fence numbers, newest first, at most 30", async () => {
    const { arena, clock } = makeArena({ ai: fakeAi().run });
    await takeAndShout(arena, "s30", { name: "Ann" });
    const lines = ((await stateOf(arena)).record as { text: string }[]).map((r) => r.text);
    expect(lines[0]).toMatch(/^pass: the microphone is free/);
    expect(lines.some((l) => /^claim: Ann took the microphone \(fence 1\)/.test(l))).toBe(true);
    expect(lines.some((l) => /^belt: Ann took the belt with 30 \(it was 0\), belt fence 1/.test(l))).toBe(true);
    for (let i = 0; i < 20; i++) {
      await takeAndShout(arena, `s${i}`);
      clock.advance(1);
    }
    expect(((await stateOf(arena)).record as unknown[]).length).toBe(30);
  });
});

describe("the audience", () => {
  it("counts who is here now, lets them cheer once a second, and forgets them after 30 seconds", async () => {
    const { arena, clock } = makeArena();
    await stateOf(arena, "a");
    await stateOf(arena, "b");
    expect((await stateOf(arena, "a")).audience).toMatchObject({ here: 2, shown: 2, cheers: 0 });
    await arena.cheer("a");
    await arena.cheer("a");
    clock.advance(1000);
    await arena.cheer("a");
    await arena.cheer("b");
    expect((await stateOf(arena, "a")).audience).toMatchObject({ cheers: 3 });
    clock.advance(31_000);
    expect((await stateOf(arena, "c")).audience).toMatchObject({ here: 1 });
  });

  it("cheers are never scored", async () => {
    const { arena } = makeArena({ ai: fakeAi().run });
    for (let i = 0; i < 20; i++) await arena.cheer(`p${i}`);
    expect((await stateOf(arena)).belt.score).toBe(0);
  });
});

describe("judge preview", () => {
  it("judges without changing the game, skips the cache so two runs are two judgements, and is not in the world", async () => {
    const ai = fakeAi();
    const { arena } = makeArena({ ai: ai.run });
    const before = JSON.stringify(await stateOf(arena));
    const a = await arena.preview({ text: "s33", pose: "side-chest" });
    const b = await arena.preview({ text: "s33", pose: "side-chest" });
    expect(a.body).toMatchObject({ judge: "ai", moderated: false, parts: { bite: 33, form: 0, fit: 0 } });
    expect(b.body).toEqual(a.body);
    expect(ai.calls).toHaveLength(2);
    expect(JSON.stringify(await stateOf(arena))).toBe(before);
    const world = makeArena({ world: true, ai: ai.run });
    expect((await world.arena.preview({ text: "s33" })).status).toBe(404);
  });
});
