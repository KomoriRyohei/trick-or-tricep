import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createArena, type Arena, type ShoutBody } from "../src/game/arena.ts";
import { memoryStorage } from "../src/game/storage.ts";
import { handleBone, planBone, type ApiRequest } from "../src/http/api.ts";
import { TAG_POSES } from "../src/shared/angles.ts";
import { playerMonster } from "../src/shared/hall.ts";
import { KINDS, KIND_PLAIN } from "../src/shared/kinds.ts";
import { poseById } from "../src/shared/poses.ts";
import { fakeAi, fakeClock, makeArena, shoutAs, stateOf, takeMic } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 100);

function req(method: string, path: string, query = "", body?: unknown): ApiRequest {
  const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
  return { method, path, query: new URLSearchParams(query), body: async () => text };
}

const shoutBody = (extra: Record<string, unknown>) => ({ me: "ann", seat: "s1", key: "k1", fence: 1, text: "s30", loud: 40, ...extra });
const goodTag = { kind: "werewolf", set: 7, pose: "front-lat-spread" } as const;

describe("P79: the tag team's shout over the wire (requirements 22.9, 22.15)", () => {
  it("accepts the player's monster and the pose just called, and refuses anything else in that place", async () => {
    const ok = await planBone(req("POST", "/api/shout", "arena=t-x", shoutBody({ tag: goodTag })));
    expect("run" in ok).toBe(true);
    const bad = [
      { ...goodTag, kind: "ghost" },
      { ...goodTag, pose: "side-chest" },
      { ...goodTag, pose: "nope" },
      { ...goodTag, set: -1 },
      { ...goodTag, set: 1.5 },
      { ...goodTag, set: "7" },
      { ...goodTag, extra: 1 },
      { kind: "werewolf", set: 7 },
      [],
      null,
      "werewolf",
    ];
    for (const tag of bad) {
      const out = await planBone(req("POST", "/api/shout", "arena=t-x", shoutBody({ tag })));
      expect(out, JSON.stringify(tag)).toEqual({ reply: { status: 400, body: { error: "bad request" } } });
    }
    // a key the server does not know is still refused
    for (const key of ["score", "total", "joints", "landmarks", "rivals", "placing"]) {
      const out = await planBone(req("POST", "/api/shout", "arena=t-x", shoutBody({ [key]: 5 })));
      expect(out, key).toEqual({ reply: { status: 400, body: { error: "bad request" } } });
    }
  });

  it("takes a pose score as a number from 0 to 100 and ignores anything else, and passes the simulated-pose mark on", async () => {
    let seen: ShoutBody | null = null;
    const stub = { shout: async (b: ShoutBody) => ((seen = b), { status: 200, body: { ok: true } }) } as unknown as Arena;
    const send = async (extra: Record<string, unknown>): Promise<ShoutBody> => {
      seen = null;
      const out = await handleBone(() => stub, req("POST", "/api/shout", "arena=t-x", shoutBody(extra)));
      expect(out.status).toBe(200);
      return seen!;
    };
    expect((await send({ pose: 87 })).pose).toBe(87);
    expect((await send({ pose: 150 })).pose).toBe(100);
    expect((await send({ pose: -3 })).pose).toBe(0);
    expect((await send({ pose: 66.6 })).pose).toBe(67);
    for (const junk of ["x", null, true, [], {}, Number.NaN]) expect("pose" in (await send({ pose: junk })), String(junk)).toBe(false);
    expect((await send({ simpose: true })).simpose).toBe(true);
    expect("simpose" in (await send({ simpose: false }))).toBe(false);
    expect((await send({ tag: goodTag })).tag).toEqual(goodTag);
    expect((await send({})).tag).toBeUndefined();
    const refused = await handleBone(() => stub, req("POST", "/api/shout", "arena=t-x", shoutBody({ simpose: "yes" })));
    expect(refused.status).toBe(400);
  });

  it("refuses a simulated pose in the world arena before any object is reached, like a typed shout", async () => {
    for (const query of ["", "arena=world"]) {
      const out = await planBone(req("POST", "/api/shout", query, shoutBody({ simpose: true })));
      expect(out).toEqual({ reply: { status: 403, body: { error: "simulated-pose-not-allowed" } } });
    }
    const { arena } = makeArena({ world: true });
    const out = await arena.shout({ me: "ann", seat: "s1", key: "k1", fence: 1, text: "hello there", loud: 10, simpose: true });
    expect(out).toEqual({ status: 403, body: { error: "simulated-pose-not-allowed" } });
    // elsewhere it is a test, and the record says so
    const t = makeArena({ arenaId: "t-sim" });
    const { seat, got } = await takeMic(t.arena, "ann");
    const shout = await shoutAs(t.arena, { seat, fence: got.body.fence as number, text: "s30", me: "ann", simpose: true, pose: 91 });
    expect(shout.status).toBe(200);
    const records = ((await stateOf(t.arena)).record as { text: string }[]).map((r) => r.text);
    expect(records.some((l) => /simulated pose \(test\)/.test(l))).toBe(true);
  });
});

describe("P79: the judge hears the player's monster, and nothing staged or measured is stored (requirements 22.9, 22.15, 22.17, 22.19)", () => {
  it("tells the judge the player's own monster and the pose just called, for every kind", async () => {
    for (const kind of KINDS) {
      const ai = fakeAi();
      const { arena } = makeArena({ ai: ai.run, arenaId: "t-judged" });
      const { seat, got } = await takeMic(arena, "ann");
      const tag = { kind, set: 12, pose: "front-lat-spread" };
      const out = await shoutAs(arena, { seat, fence: got.body.fence as number, text: "s30", me: "ann", tag });
      expect(out.status).toBe(200);
      expect(ai.calls).toHaveLength(1);
      const content = ai.calls[0]!.messages[1]!.content;
      const monster = playerMonster("t-judged", "ann", kind, 12);
      expect(content).toContain(`Pose: ${poseById("front-lat-spread")!.name}`);
      expect(content).toContain(`<contestant>${monster.number} | `);
      expect(content).toContain(`| ${KIND_PLAIN[kind]}</contestant>`);
    }
  });

  it("is the same monster for the same player and another for another player or another set", () => {
    fc.assert(
      fc.property(fc.constantFrom(...KINDS), fc.integer({ min: 0, max: 1000 }), (kind, set) => {
        const a = playerMonster("t-eq", "ann", kind, set);
        expect(playerMonster("t-eq", "ann", kind, set)).toEqual(a);
        expect(a.kind).toBe(kind);
        const others = [playerMonster("t-eq", "ben", kind, set), playerMonster("t-eq", "ann", kind, set + 1)];
        expect(others.some((o) => o.name !== a.name || o.number !== a.number || o.death !== a.death)).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("does not keep the pose score, the rivals or a placing anywhere: the answer, the record, the belt and the hall have only the shout's own numbers", async () => {
    const ai = fakeAi();
    const { arena } = makeArena({ ai: ai.run, arenaId: "t-nostore" });
    const { seat, got } = await takeMic(arena, "ann");
    const out = await shoutAs(arena, { seat, fence: got.body.fence as number, text: "s30", me: "ann", loud: 0, tag: goodTag, pose: 91 });
    expect(out.status).toBe(200);
    expect(out.body).not.toHaveProperty("pose");
    expect(out.body.total).toBe(30);
    const s = await stateOf(arena);
    const lines = (s.record as { text: string }[]).map((r) => r.text).join("\n");
    expect(lines).not.toMatch(/91|pose|rival|placing/i);
    expect(s.belt.score).toBe(30);
    expect(JSON.stringify(s.hall)).not.toMatch(/91|pose|rival/i);
    expect(Object.keys(s.belt).sort()).toEqual(["at", "mine", "name", "score", "shout", "version"]);
  });

  it("changes nothing in the world's belt rule: only the shout's own score decides, whatever pose score comes with it", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 70 }), fc.boolean(), async (pose, shoutTotal, withTag) => {
        const ai = fakeAi();
        const clock = fakeClock();
        const { arena } = makeArena({ ai: ai.run, clock, arenaId: "t-belt" });
        const { seat, got } = await takeMic(arena, "ann");
        const out = await shoutAs(arena, { seat, fence: got.body.fence as number, text: `s${shoutTotal}`, me: "ann", loud: 0, pose, ...(withTag ? { tag: goodTag } : {}) });
        expect(out.body.total).toBe(shoutTotal);
        expect((await stateOf(arena)).belt.score).toBe(shoutTotal);
      }),
      { numRuns: 25 },
    );
  });
});

describe("P80: the camera option is the server's to switch off (requirements 22.25)", () => {
  const stateWith = async (tagCamera: boolean | undefined) => {
    const arena = createArena({ storage: memoryStorage(), now: fakeClock().now, world: false, arenaId: "t-cam", ...(tagCamera === undefined ? {} : { tagCamera }) });
    return stateOf(arena);
  };

  it("says `tag.camera` true by default and when on, false when TAG_CAMERA is off", async () => {
    expect((await stateWith(undefined)).tag).toEqual({ camera: true });
    expect((await stateWith(true)).tag).toEqual({ camera: true });
    expect((await stateWith(false)).tag).toEqual({ camera: false });
  });

  it("says the kind of the contestant on stage, so a test can choose a call that fits it", async () => {
    const s = await stateWith(undefined);
    expect(KINDS).toContain(s.contestant.kind);
  });

  it("has the called poses the judge accepts as `tag.pose`", async () => {
    for (const pose of TAG_POSES) {
      const out = await planBone(req("POST", "/api/shout", "arena=t-x", shoutBody({ tag: { ...goodTag, pose } })));
      expect("run" in out, pose).toBe(true);
    }
  });
});
