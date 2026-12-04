import { describe, expect, it } from "vitest";
import { createArenaObject, type AiBinding } from "../src/arena-object.ts";
import { fakeStorage } from "./support/fake-storage.ts";

const NOW = 1_700_000_000_000;
const req = (method: string, path: string, query = "", body?: unknown) => ({
  method,
  path,
  query: new URLSearchParams(query),
  body: async () => (body === undefined ? "" : JSON.stringify(body)),
});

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

describe("the arena object", () => {
  it("calls Workers AI with the model, temperature 0, max_tokens and a json_schema response format, and scores from its answer", async () => {
    const { ai, calls } = binding();
    let clock = NOW;
    const object = createArenaObject({ storage: fakeStorage(), now: () => clock, ai });
    const q = "arena=e2e-t";
    const take = await object.fetch(req("POST", "/api/take", q, { me: "ann", seat: "s1", key: "k1", name: "Ann" }));
    expect(take.body).toMatchObject({ result: "received", fence: 1 });
    const shout = await object.fetch(req("POST", "/api/shout", q, { me: "ann", seat: "s1", key: "k2", fence: 1, text: "Abs? That's a xylophone!", loud: 100, name: "Ann", typed: true }));
    expect(shout.body).toMatchObject({ judge: "ai", total: 30 + 10 + 5 + 30, took: true, comment: "Rattles in tune." });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.model).toBe("@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    expect(calls[0]!.input).toMatchObject({ temperature: 0, max_tokens: 120, response_format: { type: "json_schema" } });
    expect(calls[0]!.input.response_format.json_schema.required).toEqual(["moderation", "category", "bite", "form", "fit", "call", "comment"]);
    expect(calls[0]!.input.messages[1].content).toMatch(/^Pose: .+\n<contestant>[\s\S]*<\/contestant>\n<shout>Abs\? That's a xylophone!<\/shout>$/);
    clock += 1;
  });

  it("uses the model named in JUDGE_MODEL", async () => {
    const { ai, calls } = binding();
    const object = createArenaObject({ storage: fakeStorage(), now: () => NOW, ai, model: "@cf/example/other-model" });
    await object.fetch(req("POST", "/api/take", "arena=t", { me: "ann", seat: "s1", key: "k1" }));
    await object.fetch(req("POST", "/api/shout", "arena=t", { me: "ann", seat: "s1", key: "k2", fence: 1, text: "hello bones", loud: 0 }));
    expect(calls[0]!.model).toBe("@cf/example/other-model");
  });

  it("uses the house judge when there is no AI binding, and says so", async () => {
    const object = createArenaObject({ storage: fakeStorage(), now: () => NOW });
    await object.fetch(req("POST", "/api/take", "arena=t", { me: "ann", seat: "s1", key: "k1" }));
    const shout = await object.fetch(req("POST", "/api/shout", "arena=t", { me: "ann", seat: "s1", key: "k2", fence: 1, text: "Abs? That's a xylophone!", loud: 0 }));
    expect(shout.body).toMatchObject({ judge: "house" });
  });

  it("falls back to the house judge when the binding throws (the allocation is used up)", async () => {
    const ai: AiBinding = { run: async () => { throw new Error("4006: you have used up your daily free allocation of 10,000 neurons"); } };
    const object = createArenaObject({ storage: fakeStorage(), now: () => NOW, ai });
    await object.fetch(req("POST", "/api/take", "arena=t", { me: "ann", seat: "s1", key: "k1" }));
    const shout = await object.fetch(req("POST", "/api/shout", "arena=t", { me: "ann", seat: "s1", key: "k2", fence: 1, text: "Abs? That's a xylophone!", loud: 0 }));
    expect(shout.status).toBe(200);
    expect(shout.body).toMatchObject({ judge: "house" });
    const state = await object.fetch(req("GET", "/api/state", "arena=t&me=ann"));
    expect(state.body).toMatchObject({ judge: "house" });
  });

  it("keeps the world arena closed to typed shouts and remembers it after a restart", async () => {
    const storage = fakeStorage();
    const first = createArenaObject({ storage, now: () => NOW });
    expect((await first.fetch(req("GET", "/api/state", "me=ann"))).status).toBe(200);
    // a new instance over the same storage (the object was evicted): the alarm still knows which arena it is
    const second = createArenaObject({ storage, now: () => NOW });
    await second.alarm();
    const typed = await second.fetch(req("POST", "/api/shout", "", { me: "ann", seat: "s", key: "k", fence: 1, text: "hi", loud: 1, typed: true }));
    expect(typed.status).toBe(403);
  });

  it("sets the alarm for the end of the hold, and the alarm moves the microphone to the next in line", async () => {
    const storage = fakeStorage();
    let clock = NOW;
    const object = createArenaObject({ storage, now: () => clock });
    await object.fetch(req("POST", "/api/take", "arena=t", { me: "ann", seat: "a", key: "k1", name: "Ann" }));
    const queued = await object.fetch(req("POST", "/api/take", "arena=t", { me: "bob", seat: "b", key: "k2", name: "Bob" }));
    expect(queued.body).toMatchObject({ result: "queued", position: 1 });
    expect(storage.alarm).toBe(NOW + 5000);
    clock = NOW + 5000;
    await object.alarm();
    const state = await object.fetch(req("GET", "/api/state", "arena=t&me=bob&seat=b"));
    expect(state.body).toMatchObject({ mic: { state: "delivered", myTurn: true, fence: 2 } });
    expect(storage.alarm).toBe(NOW + 5000 + 8000);
    clock = NOW + 5000 + 8000;
    await object.alarm();
    expect(((await object.fetch(req("GET", "/api/state", "arena=t&me=bob&seat=b"))).body as { mic: { state: string } }).mic.state).toBe("free");
    expect(storage.alarm).toBeNull();
  });

  it("answers a refused request without touching storage", async () => {
    const storage = fakeStorage();
    const object = createArenaObject({ storage, now: () => NOW });
    const bad = await object.fetch(req("POST", "/api/take", "arena=t", { me: "ann", seat: "s", key: "k", extra: 1 }));
    expect([bad.status, bad.body]).toEqual([400, { error: "bad request" }]);
    expect([...storage.kv.list()]).toEqual([]);
  });
});
