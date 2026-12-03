import { afterEach, describe, expect, it } from "vitest";
import { createTools } from "../src/mcp-tools.ts";
import { startServer } from "../server.ts";

const T0 = 1_700_000_000_000;
const T = "deploy:web";
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function boot() {
  const clock = { now: T0 };
  const s = await startServer({ port: 0, now: () => clock.now, log: () => {} });
  closers.push(s.close);
  /** Every request the tools send. */
  const bodies: Record<string, string>[] = [];
  const calls: string[] = [];
  const recording: typeof fetch = async (input, init) => {
    calls.push(`${init?.method ?? "GET"} ${new URL(String(input)).pathname}`);
    if (init?.body) bodies.push(JSON.parse(String(init.body)));
    return fetch(input, init);
  };
  let n = 0;
  const tools = (as: string, extra: Partial<Parameters<typeof createTools>[0]> = {}) =>
    createTools({ url: s.url, as, fetch: recording, sleep: async () => {}, random: () => `r${++n}`, ...extra });
  return { ...s, clock, bodies, calls, tools };
}

describe("mcp tools: what an agent is told", () => {
  it("baton_take: received, queued (and who holds it), already holding", async () => {
    const s = await boot();
    const alice = s.tools("alice");
    const bob = s.tools("bob");
    expect(await alice.baton_take({ token: T })).toEqual({
      text: "received (fence 0)",
      structured: { result: "received", fence: 0, holding: true },
      isError: false,
    });
    expect(await bob.baton_take({ token: T })).toEqual({
      text: "queued (1), held by alice",
      structured: { result: "queued", position: 1, holding: false, holder: "alice", state: "held" },
      isError: true,
    });
    expect(await alice.baton_take({ token: T })).toEqual({
      text: "already holding (fence 0)",
      structured: { result: "already-holding", fence: 0, holding: true },
      isError: false,
    });
  });

  it("baton_take: an old received that is no longer true is lost, with no fence, and says who holds it", async () => {
    const s = await boot();
    const alice = s.tools("alice");
    await alice.baton_take({ token: T, key: "first" });
    await alice.baton_pass({ token: T, to: "bob" });
    const again = await alice.baton_take({ token: T, key: "first" });
    expect(again).toEqual({
      text: "lost: held by bob (not confirmed yet)",
      structured: { result: "lost", holder: "bob", state: "delivered", holding: false },
      isError: true,
    });
    expect(again.structured).not.toHaveProperty("fence");
  });

  it("baton_pass and baton_release: the same lines as the CLI", async () => {
    const s = await boot();
    const [alice, bob, carol] = [s.tools("alice"), s.tools("bob"), s.tools("carol")] as const;
    await alice.baton_take({ token: T });
    await bob.baton_take({ token: T });
    await carol.baton_take({ token: T });

    expect(await bob.baton_pass({ token: T, to: "carol" })).toEqual({ text: "refused: not-holder", structured: { error: "not-holder" }, isError: true });
    expect(await alice.baton_pass({ token: T, to: "alice" })).toEqual({ text: "refused: self-pass", structured: { error: "self-pass" }, isError: true });
    // A release with someone waiting goes to the head of the queue.
    expect(await alice.baton_release({ token: T })).toEqual({
      text: "passed to bob",
      structured: { result: "handed", to: "bob", version: 1 },
      isError: false,
    });
    expect((await bob.baton_take({ token: T })).text).toBe("received (fence 1)");
    // A named pass.
    expect(await bob.baton_pass({ token: T, to: "@Carol" })).toEqual({
      text: "passed to carol",
      structured: { result: "handed", to: "carol", version: 2 },
      isError: false,
    });
    expect((await carol.baton_take({ token: T })).text).toBe("received (fence 2)");
    // Nobody waits: the token is let go.
    expect(await carol.baton_release({ token: T })).toEqual({ text: "released", structured: { result: "released" }, isError: false });
    // The one who let go is told so.
    expect(await carol.baton_take({ token: T })).toMatchObject({ text: "lost: you released it", isError: true });
  });

  it("baton_status: the lines of baton status; an unknown token is an error", async () => {
    const s = await boot();
    const alice = s.tools("alice");
    expect(await alice.baton_status({ token: T })).toEqual({ text: "no such token", structured: { error: "no-such-token" }, isError: true });
    await alice.baton_take({ token: T });
    s.clock.now += 5 * 60_000 + 3_000;
    const r = await alice.baton_status({ token: T });
    expect(r.isError).toBe(false);
    expect(r.text).toBe("holder: alice (held)\nfence: 0\nheld for: 5m 3s\nleft: 24m 57s\nqueue: empty");
    expect(r.structured).toMatchObject({ result: "status", holder: "alice", state: "held", fence: 0, queue: [] });
  });
});

describe("mcp tools: who the agent is, and which key", () => {
  it("the name sent is always the one the tools were made with, whatever the arguments say", async () => {
    const s = await boot();
    const agent = s.tools("kiro-agent");
    await agent.baton_take({ token: T, as: "mallory", name: "mallory", participant: "mallory" } as unknown);
    await agent.baton_pass({ token: T, to: "bob", as: "mallory" } as unknown);
    await agent.baton_release({ token: T, as: "mallory" } as unknown);
    await agent.baton_status({ token: T, as: "mallory" } as unknown);
    expect(s.bodies.length).toBeGreaterThan(0);
    for (const b of s.bodies) {
      expect(b.as).toBe("kiro-agent");
      expect(Object.keys(b).sort()).toEqual(expect.not.arrayContaining(["name", "participant"]));
    }
    // The server never saw "mallory" anywhere.
    expect(JSON.stringify(s.bodies)).not.toContain("mallory");
  });

  it("createTools needs a valid name, and normalizes it like the CLI", async () => {
    const s = await boot();
    for (const bad of ["", " ", "a b", "-x", "x".repeat(65)]) expect(() => s.tools(bad)).toThrow();
    await s.tools("@Kiro-Agent").baton_take({ token: T });
    expect(s.bodies.at(-1)!.as).toBe("kiro-agent");
  });

  it("a given key is used, and a repeated call with it gives the first answer and never takes or queues twice", async () => {
    const s = await boot();
    const [alice, bob] = [s.tools("alice"), s.tools("bob")] as const;
    const first = await alice.baton_take({ token: T, key: "mine-1" });
    for (let i = 0; i < 3; i++) expect(await alice.baton_take({ token: T, key: "mine-1" })).toEqual(first);
    const queued = await bob.baton_take({ token: T, key: "mine-2" });
    for (let i = 0; i < 3; i++) expect(await bob.baton_take({ token: T, key: "mine-2" })).toEqual(queued);
    expect(s.bodies.filter((b) => b.key === "mine-1")).toHaveLength(4);
    const status = await alice.baton_status({ token: T });
    expect(status.structured).toMatchObject({ version: 0, queue: ["bob"] });
  });

  it("without a key, each call makes its own (mcp: and a random part)", async () => {
    const s = await boot();
    const alice = s.tools("alice");
    await alice.baton_take({ token: T });
    await alice.baton_take({ token: T });
    await alice.baton_release({ token: T });
    expect(s.bodies.map((b) => b.key)).toEqual(["mcp:r1", "mcp:r2", "mcp:r3"]);
  });

  it("an invalid token, key or name is refused as bad-input, and nothing is sent", async () => {
    const s = await boot();
    const alice = s.tools("alice");
    const refused = { text: "refused: bad-input", isError: true };
    // A bad token, or arguments that are not an object: every tool refuses.
    for (const args of [{ token: "a b" }, { token: "" }, { token: 5 }, { token: "x".repeat(201) }, null, "deploy:web", [], undefined]) {
      for (const tool of [alice.baton_take, alice.baton_release, alice.baton_status]) {
        const r = await tool(args as unknown);
        expect(r, JSON.stringify(args)).toMatchObject(refused);
        expect(r.structured).toMatchObject({ error: "bad-input" });
      }
    }
    // A bad key: the tools that send a key refuse (status sends none).
    for (const args of [{ token: T, key: "a b" }, { token: T, key: "" }, { token: T, key: 5 }, { token: T, key: null }, { token: T, key: "x".repeat(201) }]) {
      for (const tool of [alice.baton_take, alice.baton_release]) {
        const r = await tool(args as unknown);
        expect(r, JSON.stringify(args)).toMatchObject(refused);
        expect(r.structured).toMatchObject({ error: "bad-input" });
      }
    }
    for (const args of [{ token: T }, { token: T, to: "" }, { token: T, to: "a b" }, { token: T, to: 5 }, { token: T, to: "bob", key: "a b" }, { token: "a b", to: "bob" }]) {
      expect(await alice.baton_pass(args as unknown), JSON.stringify(args)).toMatchObject(refused);
    }
    expect(s.calls).toEqual([]);
  });

  it("an unreachable server: three tries with one key, then an error that says so", async () => {
    const s = await boot();
    const bodies: Record<string, string>[] = [];
    const dead: typeof fetch = async (_input, init) => {
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      throw new TypeError("fetch failed");
    };
    const r = await s.tools("alice", { fetch: dead }).baton_take({ token: T });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("cannot reach");
    expect(r.structured).toMatchObject({ error: "unreachable" });
    expect(bodies).toHaveLength(3);
    expect(new Set(bodies.map((b) => b.key)).size).toBe(1);
  });
});

describe("mcp tools: baton_take with `at`", () => {
  /** A clock the test moves, and a sleep that moves it. */
  function fakeTime(start: number) {
    const t = { now: start, slept: [] as number[] };
    return {
      t,
      deps: {
        now: () => t.now,
        sleep: async (ms: number) => {
          t.slept.push(ms);
          t.now += ms;
        },
      },
    };
  }

  it("waits until `at` and then sends", async () => {
    const s = await boot();
    const { t, deps } = fakeTime(1_000_000);
    const r = await s.tools("alice", deps).baton_take({ token: T, at: t.now + 1_000 });
    expect(t.slept).toEqual([1_000]);
    expect(r.text).toBe("received (fence 0)");
  });

  it("an `at` in the past sends at once", async () => {
    const s = await boot();
    const { t, deps } = fakeTime(1_000_000);
    const r = await s.tools("alice", deps).baton_take({ token: T, at: t.now - 5 });
    expect(t.slept).toEqual([]);
    expect(r.text).toBe("received (fence 0)");
  });

  it("an `at` exactly 5 minutes ahead is waited for, and one more than that is refused without waiting or sending", async () => {
    const s = await boot();
    const { t, deps } = fakeTime(1_000_000);
    const ok = await s.tools("alice", deps).baton_take({ token: T, at: t.now + 5 * 60_000 });
    expect(t.slept).toEqual([5 * 60_000]);
    expect(ok.text).toBe("received (fence 0)");

    const calls = s.calls.length;
    t.slept.length = 0;
    const tooFar = await s.tools("bob", deps).baton_take({ token: T, at: t.now + 5 * 60_000 + 1 });
    expect(tooFar).toMatchObject({ text: "refused: bad-input", isError: true });
    expect(t.slept).toEqual([]);
    expect(s.calls.length).toBe(calls);
  });

  it("an `at` that is not a whole number is refused without waiting or sending", async () => {
    const s = await boot();
    const { t, deps } = fakeTime(1_000_000);
    for (const at of [1.5, Number.NaN, Number.POSITIVE_INFINITY, "soon", null, {}]) {
      expect(await s.tools("alice", deps).baton_take({ token: T, at } as unknown), String(at)).toMatchObject({ text: "refused: bad-input", isError: true });
    }
    expect(t.slept).toEqual([]);
    expect(s.calls).toEqual([]);
  });
});
