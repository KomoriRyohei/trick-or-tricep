import { describe, expect, it } from "vitest";
import { createArenaObject, type AiBinding } from "../src/arena-object.ts";
import { INTRO_MS } from "../../bone-classic/src/shared/round.ts";
import { fakeStorage } from "./support/fake-storage.ts";

const NOW = 1_700_000_000_000;
const CALL = "Nice wings! I can see the sky through your back! Hollow bones, zero percent body!";
const req = (method: string, path: string, query = "", body?: unknown) => ({
  method,
  path,
  query: new URLSearchParams(query),
  body: async () => (body === undefined ? "" : JSON.stringify(body)),
});
const q = "c=abcd1234";

function binding() {
  const calls: { model: string; input: any }[] = [];
  const ai: AiBinding = {
    async run(model, input) {
      calls.push({ model, input });
      return { response: { moderation: "ok", bite: 30, form: 10, fit: 5, call: true, comment: "Rattles in tune." } };
    },
  };
  return { ai, calls };
}

/** A clock the test moves by hand: the number call (7 s) comes before the first pose, so a cheer needs time to pass. */
function handClock() {
  let t = NOW;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
}

/** Join as a seat, start a round, wait for the number call to end, and read the fence of place 1. */
async function startRound(object: ReturnType<typeof createArenaObject>, clock: ReturnType<typeof handClock>) {
  await object.fetch(req("POST", "/api/hall/join", q, { me: "bob", role: "seat", name: "Bob" }));
  await object.fetch(req("POST", "/api/hall/start", q, { me: "bob" }));
  const early = (await object.fetch(req("GET", "/api/hall/state", `${q}&me=bob`))).body as { round: { intro: boolean } };
  expect(early.round.intro).toBe(true);
  clock.advance(INTRO_MS + 500);
  const s = (await object.fetch(req("GET", "/api/hall/state", `${q}&me=bob`))).body as { places: { fence: number }[] };
  return s.places[0]!.fence;
}

describe("the contest object", () => {
  it("calls Workers AI with the model, temperature 0, max_tokens and a json_schema response format, and scores from its answer", async () => {
    const { ai, calls } = binding();
    const clock = handClock();
    const object = createArenaObject({ storage: fakeStorage(), now: clock.now, ai });
    const fence = await startRound(object, clock);
    const out = await object.fetch(req("POST", "/api/hall/cheer", q, { me: "bob", key: "k1", place: 0, fence, text: CALL, loud: 50, typed: true }));
    expect(out.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.model).toBe("@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    expect(calls[0]!.input).toMatchObject({ temperature: 0, response_format: { type: "json_schema" } });
    expect(typeof calls[0]!.input.max_tokens).toBe("number");
    expect(out.body).toMatchObject({ judge: "ai" });
  });

  it("uses the model named in JUDGE_MODEL", async () => {
    const { ai, calls } = binding();
    const clock = handClock();
    const object = createArenaObject({ storage: fakeStorage(), now: clock.now, ai, model: "@cf/example/other-model" });
    const fence = await startRound(object, clock);
    await object.fetch(req("POST", "/api/hall/cheer", q, { me: "bob", key: "k1", place: 0, fence, text: CALL, loud: 0, typed: true }));
    expect(calls[0]!.model).toBe("@cf/example/other-model");
  });

  it("uses the house judge when there is no AI binding, and says so", async () => {
    const clock = handClock();
    const object = createArenaObject({ storage: fakeStorage(), now: clock.now });
    const fence = await startRound(object, clock);
    const out = await object.fetch(req("POST", "/api/hall/cheer", q, { me: "bob", key: "k1", place: 0, fence, text: CALL, loud: 0, typed: true }));
    expect(out.body).toMatchObject({ judge: "house" });
    expect(((await object.fetch(req("GET", "/api/hall/state", `${q}&me=bob`))).body as { judge: string }).judge).toBe("house");
  });

  it("falls back to the house judge when the binding throws (the allocation is used up)", async () => {
    const ai: AiBinding = { run: async () => { throw new Error("4006: you have used up your daily free allocation of 10,000 neurons"); } };
    const clock = handClock();
    const object = createArenaObject({ storage: fakeStorage(), now: clock.now, ai });
    const fence = await startRound(object, clock);
    const out = await object.fetch(req("POST", "/api/hall/cheer", q, { me: "bob", key: "k1", place: 0, fence, text: CALL, loud: 0, typed: true }));
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ judge: "house" });
    expect(((await object.fetch(req("GET", "/api/hall/state", `${q}&me=bob`))).body as { judge: string }).judge).toBe("house");
  });

  it("answers a refused request without touching storage", async () => {
    const storage = fakeStorage();
    const object = createArenaObject({ storage, now: () => NOW });
    const bad = await object.fetch(req("POST", "/api/hall/step", q, { me: "ann", key: "k", kind: "mummy", extra: 1 }));
    expect([bad.status, bad.body]).toEqual([400, { error: "bad request" }]);
    expect([...storage.kv.list()]).toEqual([]);
  });

  it("does not answer the arena's old routes, and an old alarm does nothing", async () => {
    const storage = fakeStorage();
    const object = createArenaObject({ storage, now: () => NOW });
    expect((await object.fetch(req("GET", "/api/state", "me=ann"))).status).toBe(404);
    expect((await object.fetch(req("POST", "/api/take", "", { me: "ann", seat: "s", key: "k" }))).status).toBe(404);
    await object.alarm();
    expect(storage.alarm).toBeNull();
  });

  it("keeps the five places across a restart of the object (the lease is memory; the places are storage)", async () => {
    const storage = fakeStorage();
    const first = createArenaObject({ storage, now: () => NOW });
    const step = await first.fetch(req("POST", "/api/hall/step", q, { me: "ann", key: "k1", kind: "werewolf", name: "Ann", place: 2 }));
    expect(step.body).toMatchObject({ result: "placed", place: 2 });
    const second = createArenaObject({ storage, now: () => NOW });
    const s = (await second.fetch(req("GET", "/api/hall/state", `${q}&me=bob`))).body as { places: { house: boolean; name: string }[] };
    expect(s.places[2]).toMatchObject({ house: false, name: "Ann" });
    expect(s.places.filter((p) => p.house)).toHaveLength(4);
  });
});
