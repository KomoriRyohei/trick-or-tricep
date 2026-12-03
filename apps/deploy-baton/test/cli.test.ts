import { afterEach, describe, expect, it } from "vitest";
import { run } from "../src/cli.ts";
import { startServer } from "../server.ts";

const T0 = 1_700_000_000_000;
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function boot() {
  const clock = { now: T0 };
  const s = await startServer({ port: 0, now: () => clock.now, log: () => {} });
  closers.push(s.close);
  const bodies: { url: string; body: Record<string, string> }[] = [];
  const recording: typeof fetch = async (input, init) => {
    if (init?.body) bodies.push({ url: String(input), body: JSON.parse(String(init.body)) });
    return fetch(input, init);
  };
  const cli = (args: string[], env: Record<string, string> = {}, f: typeof fetch = recording) =>
    run(args, { BATON_URL: s.url, ...env }, f, { sleep: async () => {} });
  return { ...s, clock, bodies, cli };
}

const T = "deploy:web";

describe("cli: exit codes and output", () => {
  it("take: received exits 0, queued exits 1, already holding exits 0", async () => {
    const s = await boot();
    expect(await s.cli(["take", T, "--as", "alice"])).toEqual({ code: 0, out: "received\n", err: "" });
    expect(await s.cli(["take", T, "--as", "bob"])).toEqual({ code: 1, out: "queued (1)\n", err: "" });
    expect(await s.cli(["take", T, "--as", "carol"])).toEqual({ code: 1, out: "queued (2)\n", err: "" });
    expect(await s.cli(["take", T, "--as", "alice"])).toEqual({ code: 0, out: "already holding\n", err: "" });
  });

  it("pass: handed exits 0, a refusal exits 1 with the reason", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    expect(await s.cli(["pass", T, "@Bob", "--as", "bob"])).toEqual({ code: 1, out: "", err: "refused: not-holder\n" });
    expect(await s.cli(["pass", T, "@alice", "--as", "alice"])).toEqual({ code: 1, out: "", err: "refused: self-pass\n" });
    expect(await s.cli(["pass", "deploy:none", "@bob", "--as", "alice"])).toEqual({ code: 1, out: "", err: "refused: no-such-token\n" });
    expect(await s.cli(["pass", T, "@Bob", "--as", "alice"])).toEqual({ code: 0, out: "passed to bob\n", err: "" });
    // The named holder confirms with a take.
    expect(await s.cli(["take", T, "--as", "bob"])).toEqual({ code: 0, out: "received\n", err: "" });
  });

  it("status: prints the holder, the time and the queue; an unknown token exits 1", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    await s.cli(["take", T, "--as", "bob"]);
    s.clock.now += 5 * 60_000 + 3_000;
    const r = await s.cli(["status", T]);
    expect(r.code).toBe(0);
    expect(r.out).toBe("holder: alice (held)\nheld for: 5m 3s\nleft: 24m 57s\nqueue: bob\n");
    expect(await s.cli(["status", "deploy:none"])).toEqual({ code: 1, out: "", err: "no such token\n" });
  });

  it("wrong use exits 2", async () => {
    const s = await boot();
    const noMachineName = { USER: "someone", LOGNAME: "someone", HOSTNAME: "somehost", HOME: "/home/someone" };
    for (const [args, env] of [
      [[], {}],
      [["fly", T], {}],
      [["take"], {}],
      [["take", "a b", "--as", "alice"], {}],
      [["take", T], noMachineName],
      [["take", T, "--as", "a b"], {}],
      [["take", T, "--as"], {}],
      [["take", T, "--as", "alice", "--nope"], {}],
      [["take", T, "extra", "--as", "alice"], {}],
      [["pass", T, "--as", "alice"], {}],
      [["pass", T, "@a b", "--as", "alice"], {}],
      [["status", T, "extra"], {}],
    ] as [string[], Record<string, string>][]) {
      const r = await s.cli(args, env);
      expect(r.code, JSON.stringify(args)).toBe(2);
      expect(r.err).not.toBe("");
    }
    // None of them reached the server.
    expect(s.bodies).toEqual([]);
  });

  it("the server cannot be reached: three tries, then exit 2", async () => {
    const r = await run(["take", T, "--as", "alice"], { BATON_URL: "http://127.0.0.1:1" }, fetch, { sleep: async () => {} });
    expect(r.code).toBe(2);
    expect(r.err).toContain("cannot reach");
  });

  it("a bad BATON_URL exits 2", async () => {
    expect((await run(["status", T], { BATON_URL: "not a url" }, fetch, { sleep: async () => {} })).code).toBe(2);
  });
});

describe("cli: who and which key", () => {
  it("--as wins over BATON_AS, and BATON_AS is used alone", async () => {
    const s = await boot();
    await s.cli(["take", T], { BATON_AS: "alice" });
    await s.cli(["take", T, "--as=bob"], { BATON_AS: "alice" });
    expect(s.bodies.map((b) => b.body.as)).toEqual(["alice", "bob"]);
  });

  it("--key wins over BATON_KEY, and BATON_KEY is used alone", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"], { BATON_KEY: "from-env" });
    await s.cli(["take", T, "--as", "bob", "--key", "from-flag"], { BATON_KEY: "from-env" });
    expect(s.bodies.map((b) => b.body.key)).toEqual(["from-env", "from-flag"]);
  });

  it("without a run id or a key, each run of the command gets its own key", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    await s.cli(["take", T, "--as", "alice"]);
    const keys = s.bodies.map((b) => b.body.key);
    expect(new Set(keys).size).toBe(2);
  });

  it("a failed connection is sent again with the same key and the answer is the first one", async () => {
    const s = await boot();
    let calls = 0;
    const flaky: typeof fetch = async (input, init) => {
      if (init?.body) {
        calls++;
        s.bodies.push({ url: String(input), body: JSON.parse(String(init.body)) });
        if (calls < 3) throw new TypeError("fetch failed");
      }
      return fetch(input, init);
    };
    const r = await s.cli(["take", T, "--as", "alice"], {}, flaky);
    expect(r).toEqual({ code: 0, out: "received\n", err: "" });
    expect(s.bodies).toHaveLength(3);
    expect(new Set(s.bodies.map((b) => b.body.key)).size).toBe(1);

    // Three failures in a row: three tries with one key, then exit 2.
    s.bodies.length = 0;
    calls = -100;
    const dead: typeof fetch = async (input, init) => {
      if (init?.body) s.bodies.push({ url: String(input), body: JSON.parse(String(init.body)) });
      throw new TypeError("fetch failed");
    };
    expect((await s.cli(["take", T, "--as", "bob"], {}, dead)).code).toBe(2);
    expect(s.bodies).toHaveLength(3);
    expect(new Set(s.bodies.map((b) => b.body.key)).size).toBe(1);
  });

  it("in GitHub Actions the key comes from GITHUB_RUN_ID, and differs for a take and a pass of one run", async () => {
    const s = await boot();
    const ci = { GITHUB_RUN_ID: "4242" };
    await s.cli(["take", T, "--as", "ci:web"], ci);
    await s.cli(["pass", T, "@alice", "--as", "ci:web"], ci);
    const [take, pass] = s.bodies.map((b) => b.body.key);
    expect(take).toContain("4242");
    expect(pass).toContain("4242");
    expect(take).not.toBe(pass);
  });
});

describe("cli: a CI re-run", () => {
  it("a re-run of the job that holds the token takes nothing twice", async () => {
    const s = await boot();
    const ci = { GITHUB_RUN_ID: "1" };
    for (let i = 0; i < 3; i++) expect(await s.cli(["take", T, "--as", "ci:web"], ci)).toEqual({ code: 0, out: "received\n", err: "" });
    const status = await s.cli(["status", T]);
    expect(status.out).toContain("holder: ci:web (held)");
    expect(status.out).toContain("queue: empty");
  });

  it("a re-run of a job that is queued does not queue twice", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    const ci = { GITHUB_RUN_ID: "8" };
    for (let i = 0; i < 3; i++) expect(await s.cli(["take", T, "--as", "bob"], ci)).toEqual({ code: 1, out: "queued (1)\n", err: "" });
    expect((await s.cli(["status", T])).out).toContain("queue: bob\n");
  });

  it("a re-run whose old take said received, after the token moved on, exits 1 with lost", async () => {
    const s = await boot();
    const ci = { GITHUB_RUN_ID: "7" };
    expect((await s.cli(["take", T, "--as", "alice"], ci)).code).toBe(0);
    expect((await s.cli(["pass", T, "@bob", "--as", "alice"], ci)).code).toBe(0);
    const again = await s.cli(["take", T, "--as", "alice"], ci);
    expect(again.code).toBe(1);
    expect(again.out).toBe("");
    expect(again.err).toMatch(/^lost: held by bob/);
  });
});
