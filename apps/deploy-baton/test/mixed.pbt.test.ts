import { memoryStore } from "@one-baton/kit";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBaton, type Baton } from "../src/baton.ts";
import { run } from "../src/cli.ts";
import { createTools } from "../src/mcp-tools.ts";
import { startServer } from "../server.ts";

/**
 * Property 10: one right, every kind of caller. A human at the CLI, a CI job, and an agent contend for the same token:
 * the MCP tool handlers and the CLI go through the HTTP server, and a third kind calls the core directly on the same store.
 */

const numRuns = Number(process.env.PBT_RUNS ?? 200);
// A server is in the loop, so these run a quarter as many times as the others.
const runs = Math.max(20, Math.floor(numRuns / 4));
const T0 = 1_700_000_000_000;
// The limits of the spec, written out here and not imported from the code under test.
const MAX = 30 * 60_000;
const LEASE = 10 * 60_000;
const PEOPLE = ["alice", "bob", "carol", "dave", "erin"];

type Kind = "mcp" | "cli" | "core";
const kind = fc.constantFrom<Kind>("mcp", "cli", "core");
const person = fc.constantFrom(...PEOPLE);
const tick = fc.oneof(fc.constantFrom(0, 1, LEASE - 1, LEASE, MAX - 1, MAX), fc.integer({ min: 0, max: 2_400_000 }));

/** What an answer means, in the words every kind of caller shares. */
interface Norm {
  result?: string;
  fence?: number;
  position?: number;
  to?: string;
  error?: string;
}

function pick(a: Record<string, unknown>): Norm {
  const out: Norm = {};
  if (typeof a.result === "string") out.result = a.result;
  if (typeof a.fence === "number") out.fence = a.fence;
  if (typeof a.position === "number") out.position = a.position;
  if (typeof a.to === "string") out.to = a.to;
  if (typeof a.error === "string") out.error = a.error;
  return out;
}

function fromCli(r: { code: number; out: string; err: string }): Norm {
  const out = r.out.trim();
  const err = r.err.trim();
  let m: RegExpExecArray | null;
  if ((m = /^received \(fence (\d+)\)$/.exec(out))) return { result: "received", fence: Number(m[1]) };
  if ((m = /^already holding \(fence (\d+)\)$/.exec(out))) return { result: "already-holding", fence: Number(m[1]) };
  if ((m = /^queued \((\d+)\)$/.exec(out))) return { result: "queued", position: Number(m[1]) };
  if ((m = /^passed to (.+)$/.exec(out))) return { result: "handed", to: m[1]! };
  if (out === "released") return { result: "released" };
  if (err.startsWith("lost:")) return { result: "lost" };
  if ((m = /^refused: (.+)$/.exec(err))) return { error: m[1]! };
  throw new Error(`cannot read the CLI output: ${JSON.stringify(r)}`);
}

const clock = { now: T0 };
let url = "";
let store = memoryStore();
let closeServer: () => Promise<void> = async () => {};
let direct: Baton;
let counter = 0;

beforeAll(async () => {
  store = memoryStore();
  const s = await startServer({ port: 0, now: () => clock.now, store, log: () => {} });
  url = s.url;
  closeServer = s.close;
  direct = createBaton({ now: () => clock.now, store });
});
afterAll(async () => {
  await closeServer();
});

/** A world a caller can reach. `url` is null for the reference world, which has only the core. */
interface World {
  core: Baton;
  url: string | null;
}

async function take(via: Kind, w: World, token: string, who: string, key: string): Promise<{ norm: Norm; holding?: boolean }> {
  if (via === "core" || w.url === null) return { norm: pick(await w.core.take(token, who, key)) };
  if (via === "cli") return { norm: fromCli(await run(["take", token, "--as", who, "--key", key], { BATON_URL: w.url }, fetch, { sleep: async () => {} })) };
  const r = await createTools({ url: w.url, as: who, sleep: async () => {} }).baton_take({ token, key });
  if (r.structured.error === "unreachable") throw new Error(String(r.structured.reason));
  return { norm: pick(r.structured), holding: r.structured.holding as boolean };
}

/** A named pass, or a release when `to` is undefined. */
async function pass(via: Kind, w: World, token: string, from: string, to: string | undefined, key: string): Promise<Norm> {
  if (via === "core" || w.url === null) return pick(await w.core.pass(token, from, to, key));
  if (via === "cli") {
    const args = to === undefined ? ["pass", token, "--as", from, "--key", key] : ["pass", token, `@${to}`, "--as", from, "--key", key];
    return fromCli(await run(args, { BATON_URL: w.url }, fetch, { sleep: async () => {} }));
  }
  const tools = createTools({ url: w.url, as: from, sleep: async () => {} });
  const r = to === undefined ? await tools.baton_release({ token, key }) : await tools.baton_pass({ token, to, key });
  if (r.structured.error === "unreachable") throw new Error(String(r.structured.reason));
  return pick(r.structured);
}

type Call = { t: "take"; who: string } | { t: "pass"; from: string; to: string | undefined };

/** The same call, by this way into the world, and on the core alone. */
async function sendBoth(call: Call, via: Kind, token: string, key: string, a: World, b: World): Promise<{ got: Norm; want: Norm }> {
  const send = (w: World, v: Kind) => (call.t === "take" ? take(v, w, token, call.who, key).then((r) => r.norm) : pass(v, w, token, call.from, call.to, key));
  return { got: await send(a, via), want: await send(b, "core") };
}

async function snapshot(token: string) {
  return { loaded: await store.load(token), hops: await store.hops(token) };
}

describe("Property 10: every kind of caller, one right", () => {
  it("callers of every kind taking a free token at the same moment: one receives it with fence 0, the others queue in distinct places", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(kind, { minLength: 2, maxLength: 12 }), async (kinds) => {
        const token = `deploy:burst-${counter++}`;
        const w: World = { core: direct, url };
        const names = kinds.map((_, i) => `n${i}`);
        const answers = await Promise.all(kinds.map((k, i) => take(k, w, token, names[i]!, `key-${i}`)));

        const winners = answers.flatMap((a, i) => (a.norm.result === "received" ? [i] : []));
        expect(winners).toHaveLength(1);
        expect(answers[winners[0]!]!.norm).toEqual({ result: "received", fence: 0 });
        const queued = answers.flatMap((a, i) => (a.norm.result === "queued" ? [{ i, position: a.norm.position! }] : []));
        expect(queued.map((q) => q.position).sort((x, y) => x - y)).toEqual(names.slice(1).map((_, i) => i + 1));
        // An agent is told whether it holds the token in one word.
        for (const [i, a] of answers.entries()) if (a.holding !== undefined) expect(a.holding).toBe(winners[0] === i);

        const status = await direct.status(token);
        if (!("result" in status)) throw new Error("no status");
        expect(status).toMatchObject({ holder: names[winners[0]!], state: "held", version: 0, fence: 0 });
        expect(status.queue).toEqual(queued.sort((x, y) => x.position - y.position).map((q) => names[q.i]));
        expect(status.queue).not.toContain(status.holder);

        // Everyone sends the same call again, each by a different way: nobody takes or queues twice.
        const before = await snapshot(token);
        const again = await Promise.all(kinds.map((_, i) => take(kinds[(i + 1) % kinds.length]!, w, token, names[i]!, `key-${i}`)));
        expect(again.map((a) => a.norm)).toEqual(answers.map((a) => a.norm));
        expect(await snapshot(token)).toEqual(before);
      }),
      { numRuns: runs },
    );
  });

  type Op =
    | { t: "take"; who: string; kind: Kind }
    | { t: "pass"; from: string; to: string; kind: Kind }
    | { t: "release"; from: string; kind: Kind }
    | { t: "tick"; ms: number }
    | { t: "resend"; i: number; kind: Kind };

  const ops: fc.Arbitrary<Op[]> = fc.array(
    fc.oneof(
      { weight: 6, arbitrary: fc.record({ t: fc.constant("take" as const), who: person, kind }) },
      { weight: 3, arbitrary: fc.record({ t: fc.constant("pass" as const), from: person, to: person, kind }) },
      { weight: 2, arbitrary: fc.record({ t: fc.constant("release" as const), from: person, kind }) },
      { weight: 3, arbitrary: fc.record({ t: fc.constant("tick" as const), ms: tick }) },
      { weight: 4, arbitrary: fc.record({ t: fc.constant("resend" as const), i: fc.nat(1000), kind }) },
    ),
    { maxLength: 25 },
  );

  it("a mixed sequence gives the answers of a run on the core alone, keeps one holder who is never queued, and a repeated call changes nothing", async () => {
    await fc.assert(
      fc.asyncProperty(ops, async (sequence) => {
        const token = `deploy:mix-${counter++}`;
        // World A: the shared server and store, reached by all three kinds. World B: the core alone, as the reference.
        const a: World = { core: direct, url };
        const b: World = { core: createBaton({ now: () => clock.now, store: memoryStore() }), url: null };
        // `accepted`: the first answer was not a refusal. Only an accepted request is recorded under its key (Requirement 5.2).
        const sent: { call: Call; key: string; accepted: boolean }[] = [];

        for (const [n, op] of sequence.entries()) {
          if (op.t === "tick") {
            clock.now += op.ms;
          } else if (op.t === "resend") {
            if (sent.length === 0) continue;
            // The same call with the same key, by any way in. Whatever the way, the answer is the one the core alone gives.
            const s = sent[op.i % sent.length]!;
            const before = await snapshot(token);
            const { got, want } = await sendBoth(s.call, op.kind, token, s.key, a, b);
            expect(got, JSON.stringify({ op, key: s.key })).toEqual(want);
            // An accepted request was recorded, so sending it again changes nothing. A refused one recorded nothing, so sending it
            // again is a new request: it is decided against the token as it is now, and it may be accepted and change it
            // (a pass that was refused because the token did not exist is valid once the caller holds the token).
            if (s.accepted) expect(await snapshot(token)).toEqual(before);
          } else {
            const key = `k${n}`;
            const call: Call =
              op.t === "take" ? { t: "take", who: op.who } : { t: "pass", from: op.from, to: op.t === "pass" ? op.to : undefined };
            const { got, want } = await sendBoth(call, op.kind, token, key, a, b);
            expect(got, JSON.stringify({ op, key })).toEqual(want);
            sent.push({ call, key, accepted: got.error === undefined });
          }

          // The same state on both worlds, and the invariants on the shared one.
          const sa = await direct.status(token);
          const sb = await b.core.status(token);
          expect(sa).toEqual(sb);
          if ("result" in sa) {
            expect(sa.fence).toBe(sa.version);
            expect(sa.queue).not.toContain(sa.holder);
            expect(new Set(sa.queue).size).toBe(sa.queue.length);
            const hops = await store.hops(token);
            expect(hops.map((h) => h.version)).toEqual(hops.map((_, i) => i));
            expect(sa.version).toBe(hops.length - 1);
            expect(hops.at(-1)!.to).toBe(sa.holder);
          }
        }
      }),
      { numRuns: runs },
    );
  });

  it("an `as` in the arguments of an MCP tool never changes the name that is sent, even in a race with a human", async () => {
    const token = `deploy:as-${counter++}`;
    const seen: string[] = [];
    const spy: typeof fetch = async (input, init) => {
      if (init?.body) seen.push(JSON.parse(String(init.body)).as);
      return fetch(input, init);
    };
    const agent = createTools({ url, as: "kiro-agent", fetch: spy, sleep: async () => {} });
    const human = run(["take", token, "--as", "alice"], { BATON_URL: url }, fetch, { sleep: async () => {} });
    const mine = agent.baton_take({ token, as: "alice", key: "agent-key" } as unknown);
    await Promise.all([human, mine]);
    expect(seen).toEqual(["kiro-agent"]);
    const status = await direct.status(token);
    if (!("result" in status)) throw new Error("no status");
    // One of the two holds it and the other is queued: the agent is never "alice".
    expect([status.holder, ...status.queue].sort()).toEqual(["alice", "kiro-agent"]);
  });
});
