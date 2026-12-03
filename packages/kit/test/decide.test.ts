import { describe, expect, it } from "vitest";
import { decide } from "../src/core/decide.ts";
import type { KitConfig, TokenState, Waiter } from "../src/core/types.ts";

const state = (over: Partial<TokenState> = {}): TokenState => ({
  tokenId: "t", version: 3, rev: 7, holder: "a", holderPlace: null, status: "held", since: 100, deliveryDeadline: null, payload: null, createdAt: 0, ...over,
});
const waiter = (participant: string, seq: number, notBefore: number | null = null): Waiter => ({ participant, place: null, enqueuedAt: 0, notBefore, seq });
const queue: KitConfig = { policy: "queue" };
const claim = (participant: string) => ({ kind: "claim" as const, participant, place: null, idempotencyKey: "k" });
const pass = (from: string, to?: string) => ({ kind: "pass" as const, from, idempotencyKey: "k", ...(to ? { to } : {}) });

describe("decide, one example per state", () => {
  it("released: a claimer becomes the holder with one hop (2.1)", () => {
    const d = decide(state({ status: "released" }), [], claim("b"), 200, queue);
    expect(d.outcome).toMatchObject({ result: "received", hop: { version: 4, from: "a", to: "b" } });
    expect(d.write?.next).toMatchObject({ holder: "b", status: "held", version: 4, rev: 8, since: 200 });
  });
  it("held: a claimer joins the end of the queue (2.2)", () => {
    const d = decide(state(), [waiter("b", 5)], claim("c"), 200, queue);
    expect(d.outcome).toEqual({ result: "queued", position: 2 });
    expect(d.write?.enqueue).toMatchObject({ participant: "c", seq: 8 });
    expect(d.write?.appendHop).toBeNull();
  });
  it("delivered: the assigned holder confirms, with no new hop (2.3)", () => {
    const d = decide(state({ status: "delivered", deliveryDeadline: 500 }), [], claim("a"), 200, queue);
    expect(d.outcome).toEqual({ result: "received", hop: null });
    expect(d.write?.next).toMatchObject({ holder: "a", status: "held", version: 3 });
  });
  it("delivered and the lease has run out: another claimer takes it (2.5)", () => {
    const d = decide(state({ status: "delivered", deliveryDeadline: 150 }), [], claim("b"), 200, { policy: "queue", deliveryLease: 50 });
    expect(d.outcome).toMatchObject({ result: "received", hop: { to: "b" } });
  });
  it("held past maxHold: only the head of the queue may take it (2.6)", () => {
    const cfg: KitConfig = { policy: "queue", maxHold: 50 };
    const q = [waiter("b", 5), waiter("c", 6)];
    expect(decide(state(), q, claim("c"), 200, cfg).outcome).toEqual({ result: "queued", position: 2 });
    const d = decide(state(), q, claim("b"), 200, cfg);
    expect(d.outcome).toMatchObject({ result: "received", hop: { to: "b" } });
    expect(d.write?.dequeue?.participant).toBe("b");
  });
  it("pass with nobody waiting: the holder stays the holder, released (3.2)", () => {
    const d = decide(state(), [], pass("a"), 200, queue);
    expect(d.outcome).toEqual({ result: "waiting" });
    expect(d.write?.next).toMatchObject({ holder: "a", status: "released" });
  });
  it("pass skips a waiter whose not-before time has not come (3.5)", () => {
    const d = decide(state(), [waiter("b", 5, 999), waiter("c", 6)], pass("a"), 200, queue);
    expect(d.outcome).toMatchObject({ result: "handed", hop: { to: "c" } });
  });
  it("directed pass to a named participant delivers to them (3.3); to oneself is refused (3.6)", () => {
    const cfg: KitConfig = { policy: "directed", deliveryLease: 30 };
    const d = decide(state(), [], pass("a", "z"), 200, cfg);
    expect(d.write?.next).toMatchObject({ holder: "z", status: "delivered", deliveryDeadline: 230 });
    expect(decide(state(), [], pass("a", "a"), 200, cfg)).toEqual({ outcome: { error: "SELF_PASS" }, write: null });
  });
  it("the wrong policy is refused: claim and pass under pick, a named pass under queue, a pick under queue (2.8, 3.7)", () => {
    const pickCfg: KitConfig = { policy: "pick", rule: { pick: (payload) => ({ handover: false, payload, drawn: null }) } };
    const wrong = { outcome: { error: "WRONG_POLICY" }, write: null };
    expect(decide(state(), [], claim("b"), 200, pickCfg)).toEqual(wrong);
    expect(decide(state(), [], pass("a"), 200, pickCfg)).toEqual(wrong);
    expect(decide(state(), [], pass("a", "b"), 200, queue)).toEqual(wrong);
    expect(decide(state(), [], { kind: "pick", participant: "b", place: null, index: 0, expectVersion: 7, idempotencyKey: "k" }, 200, queue)).toEqual(wrong);
  });
  it("someone who is not the holder cannot pass (3.4)", () => {
    expect(decide(state(), [], pass("b"), 200, queue)).toEqual({ outcome: { error: "NOT_HOLDER" }, write: null });
  });
});
