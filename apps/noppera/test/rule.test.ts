import { createBatonKit, memoryStore } from "@one-baton/kit";
import { describe, expect, it } from "vitest";
import { ghostRule, pointsKey, type GhostPayload } from "../src/game/rule.ts";

const setup = async () => {
  const store = memoryStore();
  const kit = createBatonKit<GhostPayload>({ store, config: { policy: "pick", rule: ghostRule(60) }, now: () => 1000 });
  await kit.createToken({ tokenId: "ghost", firstHolder: "seed", payload: { owner: "seed", face: "x", fails: 0 } });
  const attempt = async (who: string, score: number, key: string) =>
    kit.pick("ghost", { participant: who, index: score, expectVersion: (await kit.peek("ghost"))!.rev, idempotencyKey: key, appReads: [pointsKey("seed")] });
  return { store, kit, attempt };
};

describe("the ghost changes hands only on a good enough copy", () => {
  it("a failed copy leaves the ghost where it is and gives its owner a point", async () => {
    const { store, kit, attempt } = await setup();
    expect(await attempt("b", 59, "k1")).toMatchObject({ result: "picked", handover: false, drawn: { score: 59, passed: false } });
    expect(await attempt("c", 10, "k2")).toMatchObject({ handover: false });
    const seen = (await kit.peek("ghost", "seed"))!;
    expect(seen.isHolder).toBe(true);
    expect(seen.payload).toEqual({ owner: "seed", face: "x", fails: 2 });
    expect((await store.getApp([pointsKey("seed")]))[pointsKey("seed")]?.value).toBe(2);
    expect((await kit.history("ghost"))!.hops.length).toBe(1);
  });

  it("a copy at the threshold takes the ghost, which has no face until the new holder lends one", async () => {
    const { kit, attempt } = await setup();
    expect(await attempt("b", 60, "k1")).toMatchObject({ result: "picked", handover: true, drawn: { passed: true }, hop: { from: "seed", to: "b" } });
    expect((await kit.peek("ghost", "b"))!.payload).toEqual({ owner: "b", face: null, fails: 0 });
    // Nobody can copy a face that is not there yet.
    expect(await attempt("c", 100, "k2")).toEqual({ error: "RULE_REJECTED" });
    expect(await kit.arrange("ghost", { from: "c", payload: { owner: "c", face: "y", fails: 0 }, idempotencyKey: "k3" })).toEqual({ error: "NOT_HOLDER" });
    expect(await kit.arrange("ghost", { from: "b", payload: { owner: "b", face: "y", fails: 0 }, idempotencyKey: "k4" })).toEqual({ result: "arranged" });
  });

  it("the holder cannot copy their own face, and a resend does not count twice", async () => {
    const { kit, attempt } = await setup();
    expect(await attempt("seed", 100, "k1")).toEqual({ error: "SELF_PASS" });
    const rev = (await kit.peek("ghost"))!.rev;
    const send = () => kit.pick("ghost", { participant: "b", index: 5, expectVersion: rev, idempotencyKey: "same", appReads: [pointsKey("seed")] });
    expect(await send()).toEqual(await send());
    expect((await kit.peek("ghost"))!.payload.fails).toBe(1);
  });
});
