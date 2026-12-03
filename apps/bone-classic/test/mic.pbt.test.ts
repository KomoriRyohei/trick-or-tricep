import { doStore } from "@one-baton/kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMic, DELIVERY_MS, HOLD_MS, micAlarmAt } from "../src/game/mic.ts";
import { memoryStorage } from "../src/game/storage.ts";
import { fakeClock } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 100);

async function newMic() {
  const clock = fakeClock();
  const storage = memoryStorage();
  const mic = createMic({ store: doStore(storage), now: clock.now });
  await mic.ensure();
  return { mic, clock, storage };
}

type Cmd = { kind: "take"; who: number } | { kind: "wait"; ms: number } | { kind: "expire" } | { kind: "release" };
const cmd: fc.Arbitrary<Cmd> = fc.oneof(
  fc.record({ kind: fc.constant("take" as const), who: fc.integer({ min: 0, max: 4 }) }),
  fc.record({ kind: fc.constant("wait" as const), ms: fc.integer({ min: 0, max: 9000 }) }),
  fc.constant({ kind: "expire" as const }),
  fc.constant({ kind: "release" as const }),
);

describe("P7: one microphone", () => {
  it("always has one holder on record and at most one participant who is current, over any sequence", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(cmd, { maxLength: 40 }), async (cmds) => {
        const { mic, clock } = await newMic();
        let n = 0;
        const seats = ["s0", "s1", "s2", "s3", "s4"];
        for (const c of cmds) {
          if (c.kind === "take") await mic.take(`${seats[c.who]}-${Math.floor(n / 5)}`, `k${n++}`);
          else if (c.kind === "wait") clock.advance(c.ms);
          else if (c.kind === "expire") await mic.expire();
          else {
            const v = await mic.view();
            await mic.release(v.holder, `r${n++}`);
          }
          const v = await mic.view();
          expect(typeof v.holder).toBe("string");
          expect(v.holder.length).toBeGreaterThan(0);
          const all = new Set([v.holder, ...v.queue, ...seats.flatMap((s) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `${s}-${i}`))]);
          let current = 0;
          for (const seat of all) if ((await mic.check(seat, v.fence)).current) current += 1;
          expect(current).toBeLessThanOrEqual(1);
          if (v.state === "held" && !v.expired) expect(current).toBe(1);
          if (v.state !== "held") expect(current).toBe(0);
        }
      }),
      { numRuns: runs },
    );
  });

  it("when two press at the same instant, exactly one gets it and the other is queued", async () => {
    await fc.assert(
      fc.asyncProperty(fc.boolean(), async (swap) => {
        const { mic } = await newMic();
        const pair = swap ? ["b", "a"] : ["a", "b"];
        const [x, y] = await Promise.all(pair.map((s) => mic.take(s, `key-${s}`)));
        const results = [x, y].map((r) => ("result" in r! ? r!.result : "error")).sort();
        expect(results).toEqual(["queued", "received"]);
        const v = await mic.view();
        expect(v.queue).toHaveLength(1);
        expect(v.state).toBe("held");
      }),
      { numRuns: runs },
    );
  });

  it("five pressing at once: one gets it, four are queued with different places", async () => {
    const { mic } = await newMic();
    const out = await Promise.all(["a", "b", "c", "d", "e"].map((s) => mic.take(s, `k-${s}`)));
    expect(out.filter((r) => "result" in r && r.result === "received")).toHaveLength(1);
    const places = out.flatMap((r) => ("result" in r && r.result === "queued" ? [r.position] : [])).sort();
    expect(places).toEqual([1, 2, 3, 4]);
  });

  it("a resend of the same press answers the same, and an old 'received' is not 'you hold it' any more", async () => {
    const { mic, clock } = await newMic();
    const first = await mic.take("a", "k1");
    expect(first).toMatchObject({ result: "received", fence: 1 });
    expect(await mic.take("a", "k1")).toEqual(first);
    clock.advance(HOLD_MS);
    expect(await mic.take("a", "k1")).toMatchObject({ result: "lost" });
  });
});

describe("P8: the lease", () => {
  it("is current for fewer than 5000 ms and never at or after", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 20_000 }), async (after) => {
        const { mic, clock } = await newMic();
        const got = await mic.take("a", "k1");
        if (!("fence" in got)) throw new Error("expected the microphone");
        clock.advance(after);
        const c = await mic.check("a", got.fence);
        expect(c.current).toBe(after < HOLD_MS);
      }),
      { numRuns: runs },
    );
  });

  it("after the lease the head of the queue is next (delivered, new fence), and the delivery lapses to the next", async () => {
    const { mic, clock, storage } = await newMic();
    const a = await mic.take("a", "ka");
    await mic.take("b", "kb");
    await mic.take("c", "kc");
    expect(await mic.alarmAt()).toBe(clock.now() + HOLD_MS);
    clock.advance(HOLD_MS);
    const first = await mic.expire();
    expect(first).toMatchObject({ result: "handed", to: "b" });
    expect(await mic.view()).toMatchObject({ state: "delivered", holder: "b", queue: ["c"] });
    expect(await mic.alarmAt()).toBe(clock.now() + DELIVERY_MS);
    // a second call for the same hold changes nothing
    expect(await mic.expire()).toEqual({ result: "none" });
    // b takes it within the lease: held, with the fence of the hand-over
    const b = await mic.take("b", "kb2");
    expect(b).toMatchObject({ result: "received", fence: (a as { fence: number }).fence + 1 });
    // b lets it lapse
    clock.advance(HOLD_MS);
    expect(await mic.expire()).toMatchObject({ result: "handed", to: "c" });
    clock.advance(DELIVERY_MS);
    expect(await mic.expire()).toEqual({ result: "released" });
    expect((await mic.view()).state).toBe("free");
    expect(storage.alarm).toBeNull();
  });

  it("with nobody waiting the microphone is released, and the last speaker is still the holder on record", async () => {
    const { mic, clock } = await newMic();
    await mic.take("a", "ka");
    clock.advance(HOLD_MS);
    expect(await mic.expire()).toEqual({ result: "released" });
    const v = await mic.view();
    expect(v.holder).toBe("a");
    expect(v.state).toBe("free");
    // a new seat takes it
    expect(await mic.take("a2", "ka2")).toMatchObject({ result: "received" });
  });

  it("the alarm time follows the state", () => {
    const base = { holder: "a", version: 3, since: 1000, deliveryDeadline: null };
    expect(micAlarmAt({ ...base, status: "held" })).toBe(1000 + HOLD_MS);
    expect(micAlarmAt({ ...base, status: "delivered", deliveryDeadline: 9000 })).toBe(9000);
    expect(micAlarmAt({ ...base, status: "released" })).toBeNull();
    expect(micAlarmAt(null)).toBeNull();
  });
});
