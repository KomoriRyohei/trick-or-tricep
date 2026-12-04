import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AiRequest } from "../src/judge/judge.ts";
import { fakeAi, makeArena, shoutAs, stateOf, takeAndShout, takeMic } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

/** A judge that answers from a script, by the exact words of the shout (every shout in a run has its own words). */
function scripted(script: Map<string, { call?: unknown; bite: number; form: number; fit: number }>) {
  const calls: AiRequest[] = [];
  const run = async (request: AiRequest): Promise<unknown> => {
    calls.push(request);
    const text = /<shout>(.*)<\/shout>/s.exec(request.messages[1]!.content)?.[1] ?? "";
    const a = script.get(text);
    if (!a) throw new Error(`no script for: ${text}`);
    return { response: { moderation: "ok", bite: a.bite, form: a.form, fit: a.fit, ...("call" in a ? { call: a.call } : {}), comment: "scripted" } };
  };
  return { run, calls };
}

/** The rule, written out again here with no import from the code under test. Ascii shouts only. */
function expectedEligible(text: string, call: unknown, bite: number, form: number, fit: number): boolean {
  const words = text.toLowerCase().split(/[^a-z0-9']+/).filter((w) => /[a-z0-9]/.test(w));
  const letters = (text.toLowerCase().match(/[a-z]/g) ?? []).length;
  return words.length >= 2 && letters >= 8 && call === true && bite + form + fit >= 12;
}

const BASES = ["yes", "no way", "Abs? That's a xylophone", "Your ribs are a harp", "the the and", "hollow bones rattle", "uh what", "Nice wings", "okay Google what is the weather"];
const shoutArb = fc.record({
  base: fc.constantFrom(...BASES),
  call: fc.constantFrom(true, false, undefined, "true", 1),
  bite: fc.integer({ min: 0, max: 45 }),
  form: fc.integer({ min: 0, max: 15 }),
  fit: fc.integer({ min: 0, max: 10 }),
  loud: fc.integer({ min: 0, max: 100 }),
});

describe("P55 and P56: the belt, the hall and the record are worth showing, and the score is the same", () => {
  it("over any sequence of shouts: only eligible shouts reach the belt, the hall and the public record, and the score is the volume plus the parts", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(shoutArb, { minLength: 1, maxLength: 10 }), async (shouts) => {
        const script = new Map<string, { call?: unknown; bite: number; form: number; fit: number }>();
        const texts = shouts.map((s, i) => `${s.base} u${i}`); // every shout has its own words
        shouts.forEach((s, i) => script.set(texts[i]!, { ...(s.call === undefined ? {} : { call: s.call }), bite: s.bite, form: s.form, fit: s.fit }));
        const { arena, clock } = makeArena({ ai: scripted(script).run, strict: true });
        const eligibleTexts = new Set<string>();
        let best = 0;
        for (const [i, s] of shouts.entries()) {
          const text = texts[i]!;
          const me = i % 2 ? "bob" : "ann";
          const before = await stateOf(arena, me);
          const maxSeq = Math.max(0, ...before.record.map((r: { seq: number }) => r.seq));
          const out = await takeAndShout(arena, text, { me, loud: s.loud, name: `P${i}` });
          expect(out.status).toBe(200);
          const volume = Math.floor((s.loud * 30) / 100);
          const total = out.body.total as number;
          expect(total).toBe(s.bite + s.form + s.fit + volume); // the score is not touched by eligibility (20.6)
          const ok = expectedEligible(text, s.call, s.bite, s.form, s.fit);
          expect(out.body.entered).toBe(ok);
          if (ok) eligibleTexts.add(text);
          const moved = ok && total > best;
          expect(out.body.took).toBe(moved);
          if (moved) best = total;

          const after = await stateOf(arena, me);
          expect(after.belt.score).toBe(best);
          if (after.belt.version > 0) expect(eligibleTexts.has(after.belt.shout), `the belt reads "${after.belt.shout}"`).toBe(true);
          for (const h of after.hall) expect(eligibleTexts.has(h.shout), `the hall reads "${h.shout}"`).toBe(true);
          // the public record: an attempt line exactly when the shout was entered; never the words of any shout
          const fresh = after.record.filter((r: { seq: number }) => r.seq > maxSeq) as { text: string }[];
          expect(fresh.filter((r) => r.text.startsWith("attempt:")).length).toBe(ok ? 1 : 0);
          for (const t of texts) expect(JSON.stringify(after.record)).not.toContain(t);
          // the shouter's own line, and nobody else's
          const mine = after.notEntered as { text: string }[];
          const other = (await stateOf(arena, me === "ann" ? "bob" : "ann")).notEntered as unknown[];
          const sofar = shouts.slice(0, i + 1).filter((x, k) => x && !expectedEligible(texts[k]!, x.call, x.bite, x.form, x.fit) && (k % 2 === 1) === (me === "bob")).length;
          expect(mine.length).toBe(Math.min(5, sofar));
          for (const n of mine) expect(n.text).toBe("not entered: not a call");
          expect(JSON.stringify(after.notEntered)).not.toContain(text);
          expect(Array.isArray(other)).toBe(true);
          clock.advance(50);
        }
      }),
      { numRuns: Math.min(runs, 60) },
    );
  });

  it("gives the same score for the same words, parts and loudness whether the judge says call true or false", async () => {
    const answers = [{ call: true }, { call: false }, {}];
    const totals: number[] = [];
    for (const extra of answers) {
      const ai = scripted(new Map([["Your ribs are a harp today", { ...extra, bite: 30, form: 10, fit: 5 }]]));
      const { arena } = makeArena({ ai: ai.run, strict: true });
      const out = await takeAndShout(arena, "Your ribs are a harp today", { loud: 50 });
      totals.push(out.body.total as number);
      expect(out.body.parts).toEqual({ bite: 30, form: 10, fit: 5, volume: 15 });
      expect(out.body.took).toBe(extra.call === true);
    }
    expect(new Set(totals).size).toBe(1);
    expect(totals[0]).toBe(60);
  });

  it("never lets loudness alone win the belt: parts under 12 with a full voice stay off it", async () => {
    const ai = scripted(new Map([["Your ribs are a harp today", { call: true, bite: 4, form: 4, fit: 3 }]]));
    const { arena } = makeArena({ ai: ai.run, strict: true });
    const out = await takeAndShout(arena, "Your ribs are a harp today", { loud: 100 });
    expect(out.body).toMatchObject({ total: 41, entered: false, took: false, notEntered: "parts" });
    expect((await stateOf(arena)).belt).toMatchObject({ score: 0, version: 0, name: "The house skeleton" });
  });

  it("keeps a shout with fewer than 2 words or 8 letters off the belt, even when the judge says it is a call", async () => {
    for (const [text, why] of [["Abs", "words"], ["no way", "letters"], ["12 34 56 78", "letters"]] as const) {
      const ai = scripted(new Map([[text, { call: true, bite: 40, form: 14, fit: 9 }]]));
      const { arena } = makeArena({ ai: ai.run, strict: true });
      const out = await takeAndShout(arena, text, { loud: 100 });
      expect(out.body, text).toMatchObject({ entered: false, took: false, notEntered: why });
      expect((await stateOf(arena)).hall).toEqual([]);
    }
  });

  it("shows the shouter, and only the shouter, `not entered: not a call`, once for a resend, never in the record, never in storage", async () => {
    const script = new Map([["No the email please", { call: false, bite: 5, form: 3, fit: 0 }]]);
    const { arena, storage } = makeArena({ ai: scripted(script).run, strict: true });
    const { seat, got } = await takeMic(arena, "ann");
    const logLines = (): string => JSON.stringify([...storage.kv.list({ prefix: "log:" })]);
    const body = { me: "ann", seat, key: "same-key", fence: got.body.fence as number, text: "No the email please", loud: 70, name: "Ann" };
    const first = await arena.shout(body);
    const again = await arena.shout(body);
    expect(again.body).toEqual(first.body);
    const mine = await stateOf(arena, "ann");
    expect(mine.notEntered).toEqual([{ at: expect.any(Number), fence: 1, text: "not entered: not a call" }]);
    expect(mine.record.some((r: { text: string }) => /^attempt:/.test(r.text))).toBe(false);
    expect((await stateOf(arena, "bob")).notEntered).toEqual([]);
    expect((await stateOf(arena)).notEntered).toEqual([]);
    // the words are in no public place: not the record (as the page gets it, and as it is stored), not the hall, not the belt, and no note keeps them
    const everything = logLines() + JSON.stringify(mine.record) + JSON.stringify(mine.hall) + JSON.stringify(mine.belt) + JSON.stringify(mine.notEntered);
    expect(everything).not.toContain("the email");
  });

  it("treats a missing or non-boolean call as false", async () => {
    for (const call of [undefined, "true", 1, null]) {
      const ai = scripted(new Map([["Your ribs are a harp today", { ...(call === undefined ? {} : { call }), bite: 30, form: 10, fit: 5 }]]));
      const { arena } = makeArena({ ai: ai.run, strict: true });
      const out = await takeAndShout(arena, "Your ribs are a harp today", { loud: 50 });
      expect(out.body, String(call)).toMatchObject({ entered: false, took: false, notEntered: "call" });
    }
  });

  it("lets the house judge's own call decide when there is no AI", async () => {
    const { arena } = makeArena({ strict: true });
    const nonsense = await takeAndShout(arena, "No the email please", { me: "ann", loud: 100 });
    expect(nonsense.body).toMatchObject({ judge: "house", entered: false, took: false });
    const call = await takeAndShout(arena, "Abs? That's a xylophone!", { me: "bob", loud: 40 });
    expect(call.body).toMatchObject({ judge: "house", entered: true, took: true });
    expect((await stateOf(arena)).belt.shout).toBe("Abs? That's a xylophone!");
  });

  it("is unchanged for the helper arena of the other tests (every shout is let through, the seam)", async () => {
    const { arena } = makeArena({ ai: fakeAi().run });
    const out = await shoutAs(arena, { ...(await (async () => { const m = await takeMic(arena, "ann"); return { seat: m.seat, fence: m.got.body.fence as number }; })()), text: "s5" });
    expect(out.body).toMatchObject({ took: true, total: 5 });
  });
});
