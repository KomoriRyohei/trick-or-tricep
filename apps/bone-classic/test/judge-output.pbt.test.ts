import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { houseJudge } from "../src/judge/house.ts";
import { judgeShout, type AiRequest } from "../src/judge/judge.ts";
import { parseJudgement } from "../src/judge/parse.ts";
import { POSES } from "../src/shared/poses.ts";
import { isBlocked } from "../src/shared/moderation.ts";
import { MAX } from "../src/shared/score.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

const inCaps = (j: { bite: number; form: number; fit: number }): boolean =>
  Number.isInteger(j.bite) && j.bite >= 0 && j.bite <= MAX.bite && Number.isInteger(j.form) && j.form >= 0 && j.form <= MAX.form && Number.isInteger(j.fit) && j.fit >= 0 && j.fit <= MAX.fit;

const wild = fc.oneof(
  fc.anything(),
  fc.json(),
  fc.string(),
  fc.record({ moderation: fc.oneof(fc.constant("ok"), fc.constant("blocked"), fc.string()), bite: fc.anything(), form: fc.anything(), fit: fc.anything(), comment: fc.anything() }),
  fc.record({ moderation: fc.constant("ok"), bite: fc.double(), form: fc.double(), fit: fc.double(), comment: fc.string() }),
  fc.record({ response: fc.record({ moderation: fc.constant("ok"), bite: fc.integer(), form: fc.integer(), fit: fc.integer(), comment: fc.string() }) }),
);

describe("P3: the AI parts never exceed 45, 15 and 10", () => {
  it("whatever the model returns, a judgement is null or inside the caps", () => {
    fc.assert(
      fc.property(wild, (raw) => {
        const j = parseJudgement(raw);
        if (j !== null) {
          expect(inCaps(j)).toBe(true);
          expect([...j.comment].length).toBeLessThanOrEqual(120);
          expect(j.comment).not.toMatch(/[\u0000-\u001f]/);
          expect(j.bite + j.form + j.fit).toBeLessThanOrEqual(70);
        }
      }),
      { numRuns: runs },
    );
  });

  it("clamps absurd numbers and reads the usual wrappers", () => {
    expect(parseJudgement({ moderation: "ok", bite: 9999, form: -3, fit: 1e9, call: true, comment: "x" })).toEqual({ moderation: "ok", bite: 45, form: 0, fit: 10, call: true, comment: "x" });
    // a `call` that is missing, or is not the boolean true, is false (requirements 20.2)
    expect(parseJudgement({ moderation: "ok", bite: 9999, form: -3, fit: 1e9, comment: "x" })).toEqual({ moderation: "ok", bite: 45, form: 0, fit: 10, call: false, comment: "x" });
    expect(parseJudgement('Here you go: {"moderation":"ok","bite":20,"form":5,"fit":3,"comment":"fine"} thanks')?.bite).toBe(20);
    expect(parseJudgement({ choices: [{ message: { content: '{"moderation":"ok","bite":7,"form":1,"fit":1,"comment":""}' } }] })?.bite).toBe(7);
    expect(parseJudgement({ response: '{"moderation":"ok","bite":"40","form":1,"fit":1,"comment":""}' })).toBeNull();
    expect(parseJudgement({ moderation: "maybe", bite: 1, form: 1, fit: 1 })).toBeNull();
    expect(parseJudgement(null)).toBeNull();
    expect(parseJudgement("not json at all")).toBeNull();
    expect(parseJudgement({ moderation: "blocked", category: "slur" })).toEqual({ moderation: "blocked", bite: 0, form: 0, fit: 0, comment: "", call: false, category: "slur" });
  });
});

describe("P57: the judge's call", () => {
  it("is true only for the boolean true, whatever else the model puts there", () => {
    fc.assert(
      fc.property(fc.anything(), (junk) => {
        const j = parseJudgement({ moderation: "ok", bite: 10, form: 5, fit: 2, call: junk, comment: "fine" });
        expect(j).not.toBeNull();
        expect(j!.call).toBe(junk === true);
      }),
      { numRuns: runs },
    );
    for (const call of [undefined, null, "true", 1, "yes", [], {}, 0, false]) expect(parseJudgement({ moderation: "ok", bite: 10, form: 5, fit: 2, call, comment: "" })!.call).toBe(false);
    expect(parseJudgement({ moderation: "ok", bite: 10, form: 5, fit: 2, call: true, comment: "" })!.call).toBe(true);
  });

  it("is a boolean on every answer of the house judge, for any text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), fc.constantFrom(...POSES), (t, pose) => {
        expect(typeof houseJudge(t, pose.id).call).toBe("boolean");
      }),
      { numRuns: runs },
    );
  });
});

describe("P4: any model output is usable", () => {
  const shout = fc.constantFrom("Abs? That's a xylophone!", "Nice wings! I can see the sky through your back!", "Eat a sandwich!", "hello there", "Zero percent body fat... zero percent body!");

  it("judgeShout returns a judgement inside the caps for any answer, any error, and never throws", async () => {
    await fc.assert(
      fc.asyncProperty(shout, fc.constantFrom(...POSES), wild, fc.boolean(), async (text, pose, raw, throws) => {
        const ai = async (_r: AiRequest): Promise<unknown> => {
          if (throws) throw new Error("model down");
          return raw;
        };
        const out = await judgeShout(text, pose.id, { ai });
        expect(inCaps(out.j)).toBe(true);
        expect(["ai", "house"]).toContain(out.source);
        expect(typeof out.j.comment).toBe("string");
        if (out.j.moderation === "ok") expect(out.j.comment.length).toBeGreaterThan(0);
        if (out.source === "house") expect(out.j).toEqual(houseJudge(text, pose.id));
      }),
      { numRuns: Math.min(runs, 150) },
    );
  });

  it("falls back to the house judge when there is no AI, and replaces a comment that fails the word list", async () => {
    const none = await judgeShout("Abs? That's a xylophone!", POSES[6]!.id, {});
    expect(none.source).toBe("house");
    const rude = await judgeShout("Abs? That's a xylophone!", POSES[6]!.id, {
      ai: async () => ({ response: { moderation: "ok", bite: 30, form: 10, fit: 8, comment: "you ugly fatso" } }),
    });
    expect(rude.source).toBe("ai");
    expect(isBlocked(rude.j.comment)).toBe(false);
    expect(rude.j.comment).not.toBe("");
  });

  it("does not send an empty shout or a listed word to the model", async () => {
    let calls = 0;
    const ai = async () => {
      calls += 1;
      return {};
    };
    await judgeShout("", POSES[0]!.id, { ai });
    await judgeShout("  ?! ", POSES[0]!.id, { ai });
    const blocked = await judgeShout("you fatso", POSES[0]!.id, { ai });
    expect(calls).toBe(0);
    expect(blocked.j.moderation).toBe("blocked");
  });

  it("asks the model once for the same shout and pose, and not at all after a moderated answer is cached", async () => {
    const cache = new Map<string, import("../src/judge/parse.ts").Judgement>();
    let calls = 0;
    const ai = async () => {
      calls += 1;
      return { response: { moderation: "ok", bite: 30, form: 10, fit: 5, comment: "ok" } };
    };
    const ports = { ai, cache: { get: (k: string) => cache.get(k), put: (k: string, v: import("../src/judge/parse.ts").Judgement) => void cache.set(k, v) } };
    const a = await judgeShout("Abs?  That's a XYLOPHONE!", POSES[6]!.id, ports);
    const b = await judgeShout("abs that's a xylophone", POSES[6]!.id, ports);
    expect(calls).toBe(1);
    expect(b.cached).toBe(true);
    expect(b.j).toEqual(a.j);
    await judgeShout("abs that's a xylophone", POSES[0]!.id, ports); // another pose is another judgement
    expect(calls).toBe(2);
    const cache2 = new Map<string, import("../src/judge/parse.ts").Judgement>();
    await judgeShout("hello skeleton", POSES[0]!.id, { ai: async () => ({ moderation: "blocked", category: "vulgar" }), cache: { get: (k) => cache2.get(k), put: (k, v) => void cache2.set(k, v) } });
    expect(cache2.size).toBe(0);
  });
});
