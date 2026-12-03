import { describe, expect, it } from "vitest";
import { runStoreContract } from "../../src/contract/index.ts";
import { createBatonKit } from "../../src/kit.ts";
import { doStore, firstToken } from "../../src/store/durable-object.ts";
import { fakeStorage } from "../support/fake-storage.ts";

// The kit's own properties (INV-1 to INV-8) against the Durable Object store, over the in-memory fake of its storage.
runStoreContract("Durable Object storage (fake)", () => doStore(fakeStorage()));

describe("Durable Object store: one commit is all or nothing", () => {
  it("a commit that fails halfway leaves nothing behind, whichever write fails", async () => {
    // Count the writes of one handover, then fail each of them in turn.
    const probe = fakeStorage();
    let writes = 0;
    const counting = { ...probe, kv: { ...probe.kv, put: (k: string, v: unknown) => { writes++; probe.kv.put(k, v); } } };
    const setup = async (storage: typeof probe) => {
      const kit = createBatonKit({ store: doStore(storage), config: { policy: "directed" }, now: () => 1000 });
      await kit.createToken({ tokenId: "t", firstHolder: "a", payload: null });
      await kit.claim("t", { participant: "b", idempotencyKey: "q" });
      return kit;
    };
    const kit = await setup(counting);
    writes = 0;
    await kit.pass("t", { from: "a", idempotencyKey: "p" });
    const total = writes;
    expect(total).toBeGreaterThan(2);

    for (let failAt = 1; failAt <= total; failAt++) {
      const storage = fakeStorage();
      let n = 0;
      const flaky = { ...storage, kv: { ...storage.kv, put: (k: string, v: unknown) => { if (++n === failAt) throw new Error("disk"); storage.kv.put(k, v); } } };
      n = -1000; // let the setup through
      const k = await setup(flaky);
      n = 0;
      const before = JSON.stringify([...storage.kv.list()]);
      await expect(k.pass("t", { from: "a", idempotencyKey: "p" })).rejects.toThrow("disk");
      expect(JSON.stringify([...storage.kv.list()])).toBe(before);
    }
  });

  it("two tokens whose ids start alike do not see each other's rows", async () => {
    const storage = fakeStorage();
    const kit = createBatonKit({ store: doStore(storage), config: { policy: "directed" }, now: () => 1000 });
    await kit.createToken({ tokenId: "deploy:web", firstHolder: "a", payload: null });
    await kit.createToken({ tokenId: "deploy:web:eu", firstHolder: "b", payload: null });
    await kit.claim("deploy:web", { participant: "c", idempotencyKey: "k1" });
    expect((await kit.peek("deploy:web:eu"))!.queueLength).toBe(0);
    expect((await kit.history("deploy:web"))!.hops.length).toBe(1);
    expect(firstToken(storage)).toBe("deploy:web");
  });
});
