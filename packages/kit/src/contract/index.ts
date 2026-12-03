/**
 * The store contract: the properties any `BatonStore` must satisfy for the kit's promises to hold.
 * Run it against your own store with `runStoreContract("my store", () => myStore())` inside a vitest file.
 *
 * Each property names the invariant it checks (INV-1 … INV-8, see .kiro/specs/one-baton-kit/requirements.md).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBatonKit } from "../kit.ts";
import type { AppWrite, Hop, KitConfig, Outcome, PickRule, Place, TokenState, Waiter } from "../core/types.ts";
import { faultyStore, InjectedCrash, type Fault } from "../store/faulty.ts";
import type { BatonStore } from "../store/types.ts";

export interface ContractOptions {
  /** Runs per property. Defaults to the PBT_RUNS environment variable, or 200. */
  runs?: number;
}

const T = "t";
const PEOPLE = ["a", "b", "c", "d", "e"] as const;
const person = fc.constantFrom(...PEOPLE);

interface Snapshot {
  state: TokenState;
  queue: Waiter[];
  hops: Hop[];
}

async function snapshot(store: BatonStore): Promise<Snapshot> {
  const loaded = await store.load(T);
  if (!loaded) throw new Error("token is gone");
  return { state: loaded.state, queue: loaded.queue, hops: await store.hops(T) };
}

/** INV-1, INV-3 and INV-5, checked on what is actually stored. */
function checkInvariants(snap: Snapshot): void {
  const { state, queue, hops } = snap;
  // INV-1: exactly one holder, never null.
  expect(typeof state.holder).toBe("string");
  expect(state.holder.length).toBeGreaterThan(0);
  // INV-3: versions run 0, 1, 2 … with no gap; each hop starts where the last one ended; the holder is the last `to`.
  hops.forEach((hop, i) => {
    expect(hop.version).toBe(i);
    if (i === 0) expect(hop.from).toBeNull();
    else expect(hop.from).toBe(hops[i - 1]!.to);
  });
  expect(hops.at(-1)!.to).toBe(state.holder);
  expect(state.version).toBe(hops.length - 1);
  // INV-5: nobody is queued twice, and the holder is not in the queue.
  const queued = queue.map((w) => w.participant);
  expect(new Set(queued).size).toBe(queued.length);
  expect(queued).not.toContain(state.holder);
}

const hasHop = (o: Outcome): boolean => "result" in o && "hop" in o && o.hop !== null;
const label = (o: Outcome): string => ("error" in o ? o.error : o.result);

type Op = { t: "claim"; p: string } | { t: "pass"; p: string } | { t: "passTo"; p: string; to: string };
const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ t: fc.constant("claim" as const), p: person }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant("pass" as const), p: person }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("passTo" as const), p: person, to: person }) },
);

type Kit = ReturnType<typeof createBatonKit>;
const exec = (kit: Kit, op: Op, key: string): Promise<Outcome> =>
  op.t === "claim"
    ? kit.claim(T, { participant: op.p, idempotencyKey: key })
    : op.t === "pass"
      ? kit.pass(T, { from: op.p, idempotencyKey: key })
      : kit.pass(T, { from: op.p, to: op.to, idempotencyKey: key });

/** A deliberately simple model of the token: one holder, one status, one list. No versions, no storage. */
class Model {
  holder = "a";
  status: "held" | "released" | "delivered" = "held";
  queue: string[] = [];
  hops = 1;

  apply(op: Op): { label: string; position?: number; hop: boolean } {
    if (op.t === "claim") {
      if (op.p === this.holder) {
        if (this.status !== "delivered") return { label: "already-holding", hop: false };
        this.status = "held";
        return { label: "received", hop: false };
      }
      if (this.status === "released") {
        this.give(op.p, "held");
        return { label: "received", hop: true };
      }
      const at = this.queue.indexOf(op.p);
      if (at >= 0) return { label: "queued", position: at + 1, hop: false };
      this.queue.push(op.p);
      return { label: "queued", position: this.queue.length, hop: false };
    }
    if (op.p !== this.holder) return { label: "NOT_HOLDER", hop: false };
    if (op.t === "passTo") {
      if (op.to === op.p) return { label: "SELF_PASS", hop: false };
      this.give(op.to, "delivered");
      return { label: "handed", hop: true };
    }
    if (this.queue.length > 0) {
      this.give(this.queue[0]!, "delivered");
      return { label: "handed", hop: true };
    }
    this.status = "released";
    return { label: "waiting", hop: false };
  }

  private give(to: string, status: "held" | "delivered") {
    this.holder = to;
    this.status = status;
    this.queue = this.queue.filter((p) => p !== to);
    this.hops++;
  }
}

/** Make every store call a point where the scheduler may switch to another operation. */
function interleaved(inner: BatonStore, s: fc.Scheduler): BatonStore {
  const wrap = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    await s.schedule(Promise.resolve());
    return fn(...args);
  };
  return {
    load: wrap(inner.load.bind(inner)),
    create: wrap(inner.create.bind(inner)),
    commit: wrap(inner.commit.bind(inner)),
    getIdempotency: wrap(inner.getIdempotency.bind(inner)),
    hops: wrap(inner.hops.bind(inner)),
    getApp: wrap(inner.getApp.bind(inner)),
    pendingNotices: wrap(inner.pendingNotices.bind(inner)),
    ackNotice: wrap(inner.ackNotice.bind(inner)),
  };
}

function permutations<X>(items: X[]): X[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}

/** The pick rule used by the contract: draw a card from the hand; the token changes hands only when "baba" is drawn. */
const FRESH_HAND = ["baba", "1", "2", "3"];
const rule: PickRule<{ cards: string[] }> = {
  pick(payload, index, ctx) {
    const card = payload.cards[index];
    if (!Number.isInteger(index) || card === undefined) throw new Error("no such card");
    const count = ctx.app.picks ?? null;
    const appWrites: AppWrite[] = [{ key: "picks", expectRev: count?.rev ?? null, value: ((count?.value as number | undefined) ?? 0) + 1 }];
    const handover = card === "baba";
    return { handover, drawn: card, payload: { cards: handover ? FRESH_HAND : payload.cards.filter((_, i) => i !== index) }, appWrites };
  },
};

export function runStoreContract(name: string, makeStore: () => BatonStore | Promise<BatonStore>, options: ContractOptions = {}): void {
  const numRuns = options.runs ?? Number(process.env.PBT_RUNS ?? 200);
  const directed: KitConfig = { policy: "directed" };

  describe(`store contract: ${name}`, () => {
    it("INV-1 INV-2 INV-3 INV-5: any sequence of claims, passes and resends matches the simple model", async () => {
      const step = fc.oneof({ weight: 5, arbitrary: opArb }, { weight: 1, arbitrary: fc.record({ t: fc.constant("resend" as const), i: fc.nat(40) }) });
      await fc.assert(
        fc.asyncProperty(fc.array(step, { maxLength: 40 }), async (steps) => {
          const store = await makeStore();
          let clock = 1000;
          const kit = createBatonKit({ store, config: directed, now: () => clock });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          const model = new Model();
          const done: { run: () => Promise<Outcome>; outcome: Outcome }[] = [];
          for (const [n, s] of steps.entries()) {
            clock++;
            if (s.t === "resend") {
              // Errors are never recorded, so only resends of accepted requests must repeat their answer.
              const earlier = done.filter((d) => !("error" in d.outcome));
              if (earlier.length === 0) continue;
              const target = earlier[s.i % earlier.length]!;
              const before = await snapshot(store);
              expect(await target.run()).toEqual(target.outcome);
              // INV-2: a resend adds no hop and changes nothing.
              expect(await snapshot(store)).toEqual(before);
              continue;
            }
            const expected = model.apply(s);
            const run = () => exec(kit, s, `k${n}`);
            const outcome = await run();
            done.push({ run, outcome });
            expect(label(outcome)).toBe(expected.label);
            expect(hasHop(outcome)).toBe(expected.hop);
            if (expected.position !== undefined) expect(outcome).toEqual({ result: "queued", position: expected.position });
            const snap = await snapshot(store);
            checkInvariants(snap);
            expect(snap.state.holder).toBe(model.holder);
            expect(snap.state.status).toBe(model.status);
            expect(snap.queue.map((w) => w.participant)).toEqual(model.queue);
            // INV-2: one hop per operation that changed the holder, no more.
            expect(snap.hops.length).toBe(model.hops);
          }
        }),
        { numRuns },
      );
    });

    it("INV-1 INV-3 INV-5: hold limits, delivery leases and not-before times never break the invariants", async () => {
      const step = fc.oneof(
        fc.record({ t: fc.constant("claim" as const), p: person, wait: fc.option(fc.integer({ min: 0, max: 60 }), { nil: null }) }),
        fc.record({ t: fc.constant("pass" as const), p: person }),
        fc.record({ t: fc.constant("tick" as const), ms: fc.integer({ min: 0, max: 80 }) }),
      );
      await fc.assert(
        fc.asyncProperty(fc.array(step, { maxLength: 50 }), async (steps) => {
          const store = await makeStore();
          let clock = 1000;
          const kit = createBatonKit({ store, config: { policy: "queue", maxHold: 50, deliveryLease: 30 }, now: () => clock });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          for (const [n, s] of steps.entries()) {
            if (s.t === "tick") {
              clock += s.ms;
              continue;
            }
            const before = await snapshot(store);
            const outcome =
              s.t === "claim"
                ? await kit.claim(T, { participant: s.p, idempotencyKey: `k${n}`, notBefore: s.wait === null ? null : clock + s.wait })
                : await kit.pass(T, { from: s.p, idempotencyKey: `k${n}` });
            const after = await snapshot(store);
            checkInvariants(after);
            // Requirement 3.5: nobody receives the token before their not-before time, whichever way it reaches them.
            if (hasHop(outcome)) {
              const waiter = before.queue.find((w) => w.participant === after.state.holder);
              const notBefore = waiter ? waiter.notBefore : s.t === "claim" && s.wait !== null ? clock + s.wait : null;
              expect(notBefore === null || notBefore <= clock).toBe(true);
            }
            // Expiry never leaves the token without a holder, and the holder changes only together with a hop.
            expect(after.state.holder !== before.state.holder).toBe(hasHop(outcome));
          }
        }),
        { numRuns },
      );
    });

    it("INV-1: a delivered token can be taken by someone else exactly when its lease has run out (2.5, 12.2)", async () => {
      await fc.assert(
        fc.asyncProperty(fc.integer({ min: 1, max: 60 }), fc.integer({ min: 0, max: 120 }), async (lease, elapsed) => {
          const store = await makeStore();
          let clock = 1000;
          const kit = createBatonKit({ store, config: { policy: "directed", deliveryLease: lease }, now: () => clock });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          await kit.pass(T, { from: "a", to: "b", idempotencyKey: "k1" });
          clock += elapsed;
          const outcome = await kit.claim(T, { participant: "c", idempotencyKey: "k2" });
          const snap = await snapshot(store);
          checkInvariants(snap);
          if (elapsed >= lease) {
            expect(label(outcome)).toBe("received");
            expect(snap.state.holder).toBe("c");
          } else {
            expect(outcome).toEqual({ result: "queued", position: 1 });
            expect(snap.state.holder).toBe("b");
          }
        }),
        { numRuns },
      );
    });

    it("INV-1 INV-5: a token held past its limit goes to the head of the queue, and only to the head (2.6, 12.1)", async () => {
      await fc.assert(
        fc.asyncProperty(fc.integer({ min: 5, max: 60 }), fc.integer({ min: 0, max: 120 }), fc.constantFrom("b", "c", "d"), async (maxHold, elapsed, who) => {
          const store = await makeStore();
          let clock = 1000;
          const kit = createBatonKit({ store, config: { policy: "queue", maxHold }, now: () => clock });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          await kit.claim(T, { participant: "b", idempotencyKey: "k1" });
          await kit.claim(T, { participant: "c", idempotencyKey: "k2" });
          clock += elapsed;
          const outcome = await kit.claim(T, { participant: who, idempotencyKey: "k3" });
          const snap = await snapshot(store);
          checkInvariants(snap);
          if (who === "b" && elapsed >= maxHold) {
            expect(label(outcome)).toBe("received");
            expect(snap.state.holder).toBe("b");
            expect(snap.queue.map((w) => w.participant)).toEqual(["c"]);
          } else {
            expect(label(outcome)).toBe("queued");
            expect(snap.state.holder).toBe("a");
          }
        }),
        { numRuns },
      );
    });

    it("INV-1: ids that are not real participant ids are refused and change nothing", async () => {
      const junk = fc.oneof(fc.constant(null), fc.constant(undefined), fc.constant(""), fc.integer(), fc.object(), fc.constant("z"));
      await fc.assert(
        fc.asyncProperty(junk, junk, fc.boolean(), async (who, to, released) => {
          const store = await makeStore();
          const kit = createBatonKit({ store, config: directed, now: () => 1000 });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          if (released) await kit.pass(T, { from: "a", idempotencyKey: "k0" });
          const real = (v: unknown) => typeof v === "string" && v !== "";
          for (const [n, send] of [
            () => kit.claim(T, { participant: who as string, idempotencyKey: "k1" }),
            () => kit.pass(T, { from: "a", to: to as string, idempotencyKey: "k2" }),
            () => kit.pass(T, { from: who as string, idempotencyKey: "k3" }),
          ].entries()) {
            const before = await snapshot(store);
            const outcome = await send();
            const after = await snapshot(store);
            checkInvariants(after);
            const bad = n === 1 ? to !== undefined && !real(to) : !real(who);
            if (bad) {
              expect(outcome).toEqual({ error: "INVALID_INPUT" });
              expect(after).toEqual(before);
            }
          }
          await expect(kit.createToken({ tokenId: "other", firstHolder: who as string, payload: null }).then(() => real(who))).resolves.toBe(true).catch(() => expect(real(who)).toBe(false));
          // The same goes for pick, arrange, and the idempotency key itself.
          if (!real(who)) {
            const before = await snapshot(store);
            expect(await kit.pick(T, { participant: who as string, index: 0, expectVersion: before.state.rev, idempotencyKey: "k4" })).toEqual({ error: "INVALID_INPUT" });
            expect(await kit.arrange(T, { from: who as string, payload: null, idempotencyKey: "k5" })).toEqual({ error: "INVALID_INPUT" });
            expect(await kit.claim(T, { participant: "c", idempotencyKey: who as string })).toEqual({ error: "INVALID_INPUT" });
            expect(await snapshot(store)).toEqual(before);
          }
        }),
        { numRuns },
      );
    });

    it("INV-2: the same request sent several times at once is answered once and adds at most one hop (5.1)", async () => {
      await fc.assert(
        fc.asyncProperty(fc.scheduler(), fc.array(opArb, { maxLength: 6 }), opArb, fc.integer({ min: 2, max: 4 }), async (s, prefix, op, copies) => {
          const store = await makeStore();
          let clock = 1000;
          const kit = createBatonKit({ store, config: directed, now: () => clock });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          for (const [n, earlier] of prefix.entries()) {
            clock++;
            await exec(kit, earlier, `p${n}`);
          }
          const before = await snapshot(store);
          const racing = createBatonKit({ store: interleaved(store, s), config: directed, now: () => 5000 });
          const outcomes = await s.waitFor(Promise.all(Array.from({ length: copies }, () => exec(racing, op, "same"))));
          for (const outcome of outcomes) expect(outcome).toEqual(outcomes[0]);
          const after = await snapshot(store);
          checkInvariants(after);
          expect(after.hops.length - before.hops.length).toBe(hasHop(outcomes[0]!) ? 1 : 0);
        }),
        { numRuns },
      );
    });

    it("13.5: a pick whose rule read an app record does not commit if that record changed before the commit", async () => {
      const gated: PickRule<{ cards: string[] }> = {
        pick(payload, index, ctx) {
          if ((ctx.app.gate?.value as string | undefined) !== "open") throw new Error("the gate is closed");
          return { handover: false, drawn: payload.cards[index], payload };
        },
      };
      await fc.assert(
        fc.asyncProperty(fc.scheduler(), async (s) => {
          const base = await makeStore();
          const order: string[] = [];
          const logged: BatonStore = {
            ...base,
            commit: async (tokenId, plan) => {
              const result = await base.commit(tokenId, plan);
              if (result === "ok") order.push(tokenId);
              return result;
            },
          };
          const config: KitConfig<{ cards: string[] }> = { policy: "pick", rule: gated };
          const setup = createBatonKit({ store: base, config, now: () => 1000 });
          await setup.createToken({ tokenId: T, firstHolder: "a", payload: { cards: FRESH_HAND } });
          await setup.createToken({ tokenId: "gatekeeper", firstHolder: "g", payload: { cards: [] } });
          await setup.arrange("gatekeeper", { from: "g", payload: { cards: [] }, idempotencyKey: "open", appWrites: [{ key: "gate", expectRev: null, value: "open" }] });
          const racing = createBatonKit({ store: interleaved(logged, s), config, now: () => 2000 });
          const seen = (await setup.peek(T))!.rev;
          const [picked, closed] = await s.waitFor(
            Promise.all([
              racing.pick(T, { participant: "b", index: 1, expectVersion: seen, idempotencyKey: "pick", appReads: ["gate"] }),
              racing.arrange("gatekeeper", { from: "g", payload: { cards: [] }, idempotencyKey: "close", appWrites: [{ key: "gate", expectRev: 1, value: "closed" }] }),
            ]),
          );
          expect(closed).toEqual({ result: "arranged" });
          // If the gate was closed first, the pick must have been refused: it may not commit on what it read earlier.
          if (order.indexOf("gatekeeper") < order.indexOf(T) || !order.includes(T)) expect(picked).toEqual({ error: "RULE_REJECTED" });
          else expect(label(picked)).toBe("picked");
        }),
        { numRuns },
      );
    });

    it("13.5: an app record that was deleted and written again never accepts a writer holding the old rev", async () => {
      const store = await makeStore();
      const kit = createBatonKit({ store, config: directed, now: () => 1000 });
      await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
      const write = (key: string, appWrites: AppWrite[]) => kit.arrange(T, { from: "a", payload: null, idempotencyKey: key, appWrites });
      expect(await write("w1", [{ key: "face", expectRev: null, value: 1 }])).toEqual({ result: "arranged" });
      expect(await write("w2", [{ key: "face", expectRev: 1, delete: true }])).toEqual({ result: "arranged" });
      expect((await store.getApp(["face"])).face).toBeNull();
      expect(await write("w3", [{ key: "face", expectRev: null, value: 2 }])).toEqual({ result: "arranged" });
      expect(await write("stale", [{ key: "face", expectRev: 1, value: 99 }])).toEqual({ error: "CONTENDED" });
      expect((await store.getApp(["face"])).face?.value).toBe(2);
    });

    it("INV-1 INV-6: operations racing each other end as if they had run one at a time in some order", async () => {
      await fc.assert(
        fc.asyncProperty(fc.scheduler(), fc.array(opArb, { maxLength: 8 }), fc.array(opArb, { minLength: 2, maxLength: 4 }), async (s, prefix, batch) => {
          const serial = async (order: number[]) => {
            const store = await makeStore();
            let clock = 1000;
            const kit = createBatonKit({ store, config: directed, now: () => clock });
            await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
            for (const [n, op] of prefix.entries()) {
              clock++;
              await exec(kit, op, `p${n}`);
            }
            clock = 5000;
            return { store, kit, order };
          };

          // The real run: the batch goes in all at once and the scheduler decides who moves when.
          const real = await serial([]);
          const racing = createBatonKit({ store: interleaved(real.store, s), config: directed, now: () => 5000 });
          const outcomes = await s.waitFor(Promise.all(batch.map((op, i) => exec(racing, op, `c${i}`))));
          const result = await snapshot(real.store);
          checkInvariants(result);
          // Requirement 4.4: with this few racers nobody runs out of retries.
          expect(outcomes.map(label)).not.toContain("CONTENDED");

          // INV-6: some one-at-a-time order gives the same answers and the same stored state.
          let matched = false;
          for (const order of permutations(batch.map((_, i) => i))) {
            const replay = await serial(order);
            const got: Outcome[] = [];
            for (const i of order) got[i] = await exec(replay.kit, batch[i]!, `c${i}`);
            try {
              expect(got).toEqual(outcomes);
              expect(await snapshot(replay.store)).toEqual(result);
              matched = true;
              break;
            } catch {
              /* try the next order */
            }
          }
          expect(matched).toBe(true);
        }),
        { numRuns },
      );
    });

    it("INV-1: when everyone claims a released token at once, exactly one gets it and the rest queue (4.1)", async () => {
      await fc.assert(
        fc.asyncProperty(fc.scheduler(), fc.uniqueArray(fc.constantFrom("b", "c", "d", "e"), { minLength: 2, maxLength: 4 }), async (s, claimers) => {
          const store = await makeStore();
          const setup = createBatonKit({ store, config: directed, now: () => 1000 });
          await setup.createToken({ tokenId: T, firstHolder: "a", payload: null });
          await setup.pass(T, { from: "a", idempotencyKey: "release" });
          const racing = createBatonKit({ store: interleaved(store, s), config: directed, now: () => 2000 });
          const outcomes = await s.waitFor(Promise.all(claimers.map((p) => racing.claim(T, { participant: p, idempotencyKey: `c-${p}` }))));
          expect(outcomes.filter((o) => label(o) === "received").length).toBe(1);
          expect(outcomes.filter((o) => label(o) === "queued").length).toBe(claimers.length - 1);
          const snap = await snapshot(store);
          checkInvariants(snap);
          expect(snap.hops.length).toBe(2);
        }),
        { numRuns },
      );
    });

    it("INV-1: creating the same token many times at once creates it exactly once (1.3)", async () => {
      await fc.assert(
        fc.asyncProperty(fc.scheduler(), fc.array(person, { minLength: 2, maxLength: 5 }), async (s, holders) => {
          const store = await makeStore();
          const racing = createBatonKit({ store: interleaved(store, s), config: directed, now: () => 1000 });
          const states = await s.waitFor(Promise.all(holders.map((h) => racing.createToken({ tokenId: T, firstHolder: h, payload: null }))));
          for (const state of states) expect(state).toEqual(states[0]);
          const snap = await snapshot(store);
          checkInvariants(snap);
          expect(snap.hops.length).toBe(1);
        }),
        { numRuns },
      );
    });

    it("INV-2 INV-4: crashes and lost responses, followed by resends, neither lose nor repeat a handover", async () => {
      const fault = fc.constantFrom<Fault>("crashBeforeCommit", "crashAfterCommit", "spuriousConflict");
      const step = fc.record({ op: opArb, faults: fc.array(fault, { maxLength: 3 }) });
      await fc.assert(
        fc.asyncProperty(fc.array(step, { maxLength: 30 }), async (steps) => {
          const inner = await makeStore();
          let script: Fault[] = [];
          const store = faultyStore(inner, () => script.shift() ?? null);
          let clock = 1000;
          const kit = createBatonKit({ store, config: directed, now: () => clock });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          let hops = 1;
          for (const [n, { op, faults }] of steps.entries()) {
            clock++;
            script = [...faults];
            const key = `k${n}`;
            let outcome: Outcome | undefined;
            for (let attempt = 0; attempt < 8 && !outcome; attempt++) {
              const before = await snapshot(inner);
              try {
                outcome = await exec(kit, op, key);
              } catch (error) {
                if (!(error instanceof InjectedCrash)) throw error;
                if (error.fault === "crashBeforeCommit") {
                  // INV-4: an operation that did not commit leaves nothing behind.
                  expect(await snapshot(inner)).toEqual(before);
                  expect(await inner.getIdempotency(T, key)).toBeNull();
                }
                // The caller never saw an answer, so it sends the same request again with the same key.
              }
            }
            expect(outcome).toBeDefined();
            if (hasHop(outcome!)) hops++;
            const settled = await snapshot(inner);
            checkInvariants(settled);
            // INV-2: hops = operations that changed the holder, however many times each was sent.
            expect(settled.hops.length).toBe(hops);
            if (!("error" in outcome!)) {
              expect(await exec(kit, op, key)).toEqual(outcome);
              expect(await snapshot(inner)).toEqual(settled);
            }
          }
        }),
        { numRuns },
      );
    });

    it("INV-2: the same key with a different request is refused and changes nothing (5.2)", async () => {
      await fc.assert(
        fc.asyncProperty(opArb, opArb, async (first, second) => {
          fc.pre(JSON.stringify(first) !== JSON.stringify(second));
          const store = await makeStore();
          const kit = createBatonKit({ store, config: directed, now: () => 1000 });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          const accepted = await exec(kit, first, "same-key");
          fc.pre(!("error" in accepted));
          const before = await snapshot(store);
          expect(await exec(kit, second, "same-key")).toEqual({ error: "IDEMPOTENCY_MISMATCH" });
          expect(await snapshot(store)).toEqual(before);
        }),
        { numRuns },
      );
    });

    it("INV-7: a place with a country is kept, rounded; a place without one is not stored (11.1, 11.2, 11.4, 7.4)", async () => {
      const store = await makeStore();
      const kit = createBatonKit({ store, config: { policy: "queue" }, now: () => 1000 });
      await kit.createToken({ tokenId: T, firstHolder: "a", place: { country: "JP", city: "Osaka", lat: 34.6937, lon: 135.5023, street: "x" }, payload: null });
      expect((await snapshot(store)).state.holderPlace).toEqual({ country: "JP", city: "Osaka", lat: 34.7, lon: 135.5 });
      await kit.pass(T, { from: "a", idempotencyKey: "k1" });
      await kit.claim(T, { participant: "b", place: { country: "PT", lat: 38.7223, lon: -9.1393 }, idempotencyKey: "k2" });
      const snap = await snapshot(store);
      expect(snap.state.holderPlace).toEqual({ country: "PT", lat: 38.7, lon: -9.1 });
      // Osaka to Lisbon is about 11,000 km.
      expect(snap.hops.at(-1)!.km).toBeGreaterThan(10_000);
      expect(snap.hops.at(-1)!.km).toBeLessThan(12_000);
      await kit.pass(T, { from: "b", idempotencyKey: "k3" });
      await kit.claim(T, { participant: "c", place: { country: "KR" }, idempotencyKey: "k4" });
      await kit.pass(T, { from: "c", idempotencyKey: "k5" });
      await kit.claim(T, { participant: "d", place: { city: "Nowhere", lat: 1, lon: 1 }, idempotencyKey: "k6" });
      const end = await snapshot(store);
      expect(end.hops.at(-2)!.toPlace).toEqual({ country: "KR" });
      expect(end.state.holderPlace).toBeNull();
      expect(end.hops.at(-1)!.km).toBe(0);
    });

    it("INV-2: a resend from another place is still the same request (5.5)", async () => {
      const store = await makeStore();
      const kit = createBatonKit({ store, config: { policy: "queue" }, now: () => 1000 });
      await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
      await kit.pass(T, { from: "a", idempotencyKey: "k1" });
      const first = await kit.claim(T, { participant: "b", place: { country: "JP", city: "Osaka" }, idempotencyKey: "same" });
      expect(await kit.claim(T, { participant: "b", place: { country: "JP", city: "Kyoto" }, idempotencyKey: "same" })).toEqual(first);
      expect((await snapshot(store)).hops.length).toBe(2);
    });

    it("INV-4: a commit whose conditions do not hold writes nothing, whichever condition it is (6.3)", async () => {
      const store = await makeStore();
      const kit = createBatonKit({ store, config: directed, now: () => 1000 });
      await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
      await kit.claim(T, { participant: "b", idempotencyKey: "queued-b" });
      const before = await snapshot(store);
      const { state, queue, hops } = before;
      const hop: Hop = { version: state.version + 1, from: "a", to: "c", fromPlace: null, toPlace: null, at: 1000, km: 0 };
      const good = {
        expectRev: state.rev,
        next: { ...state, holder: "c", version: hop.version, rev: state.rev + 1 },
        appendHop: hop,
        dequeue: null,
        enqueue: null,
        appWrites: [],
        appChecks: [],
        idempotency: { key: "fresh", requestHash: "h", outcome: { result: "handed", hop } as Outcome },
      };
      const stranger: Waiter = { participant: "z", place: null, enqueuedAt: 0, notBefore: null, seq: 999 };
      const bad = [
        { ...good, expectRev: state.rev - 1 },
        { ...good, idempotency: { ...good.idempotency, key: "queued-b" } },
        { ...good, appendHop: { ...hop, version: hops.at(-1)!.version } },
        { ...good, dequeue: stranger },
        { ...good, enqueue: queue[0]! },
        { ...good, appWrites: [{ key: "never-written", expectRev: 3, value: 1 }] },
        { ...good, appChecks: [{ key: "never-written", expectRev: 3 }] },
      ];
      for (const plan of bad) {
        expect(await store.commit(T, plan)).toBe("conflict");
        expect(await snapshot(store)).toEqual(before);
        expect(await store.getIdempotency(T, "fresh")).toBeNull();
        expect((await store.getApp(["never-written"]))["never-written"]).toBeNull();
      }
      expect(await store.commit(T, good)).toBe("ok");
      expect((await snapshot(store)).state.holder).toBe("c");
    });

    it("INV-7: whatever place comes in, what is stored has only country, city, lat, lon, with one decimal", async () => {
      const messy = fc.oneof(
        fc.anything(),
        fc.record(
          { country: fc.string(), city: fc.string(), lat: fc.double({ noNaN: false }), lon: fc.double({ noNaN: false }), ip: fc.ipV4(), accuracy: fc.double() },
          { requiredKeys: [] },
        ),
        fc.record({ country: fc.constant("JP"), city: fc.constant("Osaka"), lat: fc.double({ min: -90, max: 90, noNaN: true }), lon: fc.double({ min: -180, max: 180, noNaN: true }), street: fc.string() }),
      );
      const ok = (place: Place | null) => {
        if (place === null) return;
        expect(Object.keys(place).every((k) => ["country", "city", "lat", "lon"].includes(k))).toBe(true);
        expect(typeof place.country).toBe("string");
        for (const [v, max] of [[place.lat, 90], [place.lon, 180]] as const) {
          if (v === undefined) continue;
          expect(Number.isFinite(v)).toBe(true);
          expect(Math.abs(v)).toBeLessThanOrEqual(max);
          expect(Math.round(v * 10) / 10).toBe(v);
        }
        expect(place.lat === undefined).toBe(place.lon === undefined);
      };
      await fc.assert(
        fc.asyncProperty(messy, messy, messy, async (first, waiter, taker) => {
          const store = await makeStore();
          const kit = createBatonKit({ store, config: { policy: "queue" }, now: () => 1000 });
          await kit.createToken({ tokenId: T, firstHolder: "a", place: first, payload: null });
          await kit.claim(T, { participant: "b", place: waiter, idempotencyKey: "k1" });
          const queued = await snapshot(store);
          queued.queue.forEach((w) => ok(w.place));
          await kit.pass(T, { from: "a", idempotencyKey: "k2" });
          await kit.claim(T, { participant: "b", place: taker, idempotencyKey: "k3" });
          const snap = await snapshot(store);
          ok(snap.state.holderPlace);
          for (const hop of snap.hops) {
            ok(hop.fromPlace);
            ok(hop.toPlace);
            expect(Number.isFinite(hop.km) && hop.km >= 0).toBe(true);
          }
        }),
        { numRuns },
      );
    });

    it("INV-8 INV-4: a pick changes hands only when the rule says so, a stale pick changes nothing, and app writes commit with it or not at all", async () => {
      const fault = fc.constantFrom<Fault>("crashBeforeCommit", "crashAfterCommit", "spuriousConflict");
      const step = fc.oneof(
        { weight: 5, arbitrary: fc.record({ t: fc.constant("pick" as const), p: person, index: fc.integer({ min: -1, max: 5 }), stale: fc.boolean(), faults: fc.array(fault, { maxLength: 2 }) }) },
        { weight: 1, arbitrary: fc.record({ t: fc.constant("arrange" as const), p: person, cards: fc.shuffledSubarray(["baba", "1", "2", "3", "4"], { minLength: 1 }) }) },
      );
      await fc.assert(
        fc.asyncProperty(fc.array(step, { maxLength: 30 }), async (steps) => {
          const inner = await makeStore();
          let script: Fault[] = [];
          const store = faultyStore(inner, () => script.shift() ?? null);
          let clock = 1000;
          const kit = createBatonKit<{ cards: string[] }>({ store, config: { policy: "pick", rule }, now: () => clock });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: { cards: FRESH_HAND } });
          let picks = 0;
          for (const [n, s] of steps.entries()) {
            clock++;
            const before = await snapshot(inner);
            const hand = (before.state.payload as { cards: string[] }).cards;
            if (s.t === "arrange") {
              const outcome = await kit.arrange(T, { from: s.p, payload: { cards: s.cards }, idempotencyKey: `k${n}` });
              const after = await snapshot(inner);
              if (s.p !== before.state.holder) {
                expect(outcome).toEqual({ error: "NOT_HOLDER" });
                expect(after).toEqual(before);
              } else {
                expect(outcome).toEqual({ result: "arranged" });
                expect(after.state.payload).toEqual({ cards: s.cards });
                expect(after.hops).toEqual(before.hops);
                expect(after.state.holder).toBe(before.state.holder);
              }
              continue;
            }
            script = [...s.faults];
            const input = { participant: s.p, index: s.index, expectVersion: s.stale ? before.state.rev - 1 : before.state.rev, idempotencyKey: `k${n}`, appReads: ["picks"] };
            let outcome: Outcome | undefined;
            for (let attempt = 0; attempt < 6 && !outcome; attempt++) {
              try {
                outcome = await kit.pick(T, input);
              } catch (error) {
                if (!(error instanceof InjectedCrash)) throw error;
              }
            }
            script = [];
            const after = await snapshot(inner);
            checkInvariants(after);
            const refused = s.stale ? "CONTENDED" : s.p === before.state.holder ? "SELF_PASS" : hand[s.index] === undefined ? "RULE_REJECTED" : null;
            if (refused) {
              // INV-8: a pick against an old version, or one the rule refuses, writes nothing at all.
              expect(outcome).toEqual({ error: refused });
              expect(after).toEqual(before);
            } else {
              picks++;
              const drawn = hand[s.index]!;
              expect(outcome).toMatchObject({ result: "picked", drawn, handover: drawn === "baba" });
              expect(after.state.rev).toBe(before.state.rev + 1);
              if (drawn === "baba") {
                // INV-8: exactly one new hop, to the picker.
                expect(after.hops.length).toBe(before.hops.length + 1);
                expect(after.state.holder).toBe(s.p);
              } else {
                expect(after.hops).toEqual(before.hops);
                expect(after.state.holder).toBe(before.state.holder);
                expect((after.state.payload as { cards: string[] }).cards).toEqual(hand.filter((_, i) => i !== s.index));
              }
            }
            // 13.5: the app's own record moved exactly as many times as picks were committed.
            const counted = (await inner.getApp(["picks"])).picks;
            expect((counted?.value as number | undefined) ?? 0).toBe(picks);
          }
        }),
        { numRuns },
      );
    });

    it("INV-8: when several people pick from the same hand at once, exactly one pick lands (13.3)", async () => {
      await fc.assert(
        fc.asyncProperty(fc.scheduler(), fc.uniqueArray(fc.constantFrom("b", "c", "d", "e"), { minLength: 2, maxLength: 4 }), fc.integer({ min: 0, max: 3 }), async (s, pickers, index) => {
          const store = await makeStore();
          const config: KitConfig<{ cards: string[] }> = { policy: "pick", rule };
          const setup = createBatonKit({ store, config, now: () => 1000 });
          await setup.createToken({ tokenId: T, firstHolder: "a", payload: { cards: FRESH_HAND } });
          const seen = (await setup.peek(T))!.rev;
          const racing = createBatonKit({ store: interleaved(store, s), config, now: () => 2000 });
          const outcomes = await s.waitFor(
            Promise.all(pickers.map((p) => racing.pick(T, { participant: p, index, expectVersion: seen, idempotencyKey: `c-${p}`, appReads: ["picks"] }))),
          );
          expect(outcomes.filter((o) => label(o) === "picked").length).toBe(1);
          expect(outcomes.filter((o) => label(o) === "CONTENDED").length).toBe(pickers.length - 1);
          const snap = await snapshot(store);
          checkInvariants(snap);
          expect((snap.state.payload as { cards: string[] }).cards.length).toBe(index === 0 ? 4 : 3);
          expect((await store.getApp(["picks"])).picks?.value).toBe(1);
        }),
        { numRuns },
      );
    });

    it("INV-2: a handover whose response was lost is still announced when the request is sent again (6.2, 8.1)", async () => {
      const inner = await makeStore();
      let crash = true;
      const store = faultyStore(inner, () => (crash ? "crashAfterCommit" : null));
      const seen: number[] = [];
      const kit = createBatonKit({ store, config: directed, now: () => 1000, onArrive: (event) => void seen.push(event.version) });
      await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
      await expect(kit.pass(T, { from: "a", to: "b", idempotencyKey: "k1" })).rejects.toBeInstanceOf(InjectedCrash);
      expect(seen).toEqual([]);
      crash = false;
      expect(label(await kit.pass(T, { from: "a", to: "b", idempotencyKey: "k1" }))).toBe("handed");
      expect(seen).toEqual([1]);
      expect((await inner.hops(T)).length).toBe(2);
    });

    it("INV-2: an arrival is announced only after its hop is committed, once per hop even when the handler fails first (8.1–8.4)", async () => {
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { maxLength: 25 }), fc.array(fc.boolean(), { maxLength: 25 }), async (ops, failures) => {
          const store = await makeStore();
          let clock = 1000;
          const seen: number[] = [];
          let calls = 0;
          const kit = createBatonKit({
            store,
            config: directed,
            now: () => clock,
            onArrive: async (event) => {
              // The hop is already stored when the handler runs.
              expect((await store.hops(T)).some((h) => h.version === event.version && h.to === event.to)).toBe(true);
              if (failures[calls++ % Math.max(1, failures.length)]) throw new Error("handler failed");
              seen.push(event.version);
            },
          });
          await kit.createToken({ tokenId: T, firstHolder: "a", payload: null });
          for (const [n, op] of ops.entries()) {
            clock++;
            await exec(kit, op, `k${n}`);
            // 8.1: with a handler that works, every committed hop has been announced by the time the operation returns.
            if (failures.length === 0) expect(seen).toEqual((await store.hops(T)).slice(1).map((h) => h.version));
          }
          failures.length = 0;
          await kit.flushNotices(T);
          const hops = await store.hops(T);
          // Every handover is announced, in order; the first holder (version 0) is not an arrival.
          expect(seen).toEqual(hops.slice(1).map((h) => h.version));
          expect(await store.pendingNotices(T)).toEqual([]);
        }),
        { numRuns },
      );
    });
  });
}
