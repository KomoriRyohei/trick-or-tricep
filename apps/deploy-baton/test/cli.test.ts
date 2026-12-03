import { afterEach, describe, expect, it } from "vitest";
import { run, type RunOptions } from "../src/cli.ts";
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
  /** Every request the CLI sends, in order. */
  const calls: string[] = [];
  const recording: typeof fetch = async (input, init) => {
    calls.push(`${init?.method ?? "GET"} ${new URL(String(input)).pathname}`);
    if (init?.body) bodies.push({ url: String(input), body: JSON.parse(String(init.body)) });
    return fetch(input, init);
  };
  const cli = (args: string[], env: Record<string, string> = {}, f: typeof fetch = recording, options: RunOptions = {}) =>
    run(args, { BATON_URL: s.url, ...env }, f, { sleep: async () => {}, ...options });
  return { ...s, clock, bodies, calls, cli };
}

const T = "deploy:web";

describe("cli: exit codes and output", () => {
  it("take: received exits 0, queued exits 1, already holding exits 0, and each says its fence", async () => {
    const s = await boot();
    expect(await s.cli(["take", T, "--as", "alice"])).toEqual({ code: 0, out: "received (fence 0)\n", err: "" });
    expect(await s.cli(["take", T, "--as", "bob"])).toEqual({ code: 1, out: "queued (1)\n", err: "" });
    expect(await s.cli(["take", T, "--as", "carol"])).toEqual({ code: 1, out: "queued (2)\n", err: "" });
    expect(await s.cli(["take", T, "--as", "alice"])).toEqual({ code: 0, out: "already holding (fence 0)\n", err: "" });
  });

  it("pass: handed exits 0, a refusal exits 1 with the reason", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    expect(await s.cli(["pass", T, "@Bob", "--as", "bob"])).toEqual({ code: 1, out: "", err: "refused: not-holder\n" });
    expect(await s.cli(["pass", T, "@alice", "--as", "alice"])).toEqual({ code: 1, out: "", err: "refused: self-pass\n" });
    expect(await s.cli(["pass", "deploy:none", "@bob", "--as", "alice"])).toEqual({ code: 1, out: "", err: "refused: no-such-token\n" });
    expect(await s.cli(["pass", T, "@Bob", "--as", "alice"])).toEqual({ code: 0, out: "passed to bob\n", err: "" });
    // The named holder confirms it with a take, and the fence goes up by one.
    expect(await s.cli(["take", T, "--as", "bob"])).toEqual({ code: 0, out: "received (fence 1)\n", err: "" });
  });

  it("status: prints the holder, the fence, the time and the queue; an unknown token exits 1", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    await s.cli(["take", T, "--as", "bob"]);
    s.clock.now += 5 * 60_000 + 3_000;
    const r = await s.cli(["status", T]);
    expect(r.code).toBe(0);
    expect(r.out).toBe("holder: alice (held)\nfence: 0\nheld for: 5m 3s\nleft: 24m 57s\nqueue: bob\n");
    expect(await s.cli(["status", "deploy:none"])).toEqual({ code: 1, out: "", err: "no such token\n" });
  });

  it("wrong use exits 2 and sends nothing", async () => {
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
      [["pass", T, "@a b", "--as", "alice"], {}],
      [["pass", T, "@bob", "extra", "--as", "alice"], {}],
      [["pass", "a b", "--as", "alice"], {}],
      [["status", T, "extra"], {}],
      [["check", T, "--as", "alice"], {}],
      [["check", T, "--fence", "0"], noMachineName],
      [["check", T, "--as", "alice", "--fence", "x"], {}],
      [["check", T, "--as", "alice", "--fence", "-1"], {}],
      [["check", T, "--as", "alice", "--fence", "1.5"], {}],
      [["check", T, "extra", "--as", "alice", "--fence", "0"], {}],
      [["take", T, "--as", "alice", "--fence", "0"], {}],
    ] as [string[], Record<string, string>][]) {
      const r = await s.cli(args, env);
      expect(r.code, JSON.stringify(args)).toBe(2);
      expect(r.err).not.toBe("");
    }
    expect(s.bodies).toEqual([]);
    expect(s.calls).toEqual([]);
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

describe("cli: the fence, lost, and check", () => {
  it("check: current exits 0, anything else exits 1, and a number given to a holder is stale once the right moves", async () => {
    const s = await boot();
    expect(await s.cli(["check", T, "--as", "alice", "--fence", "0"])).toEqual({ code: 1, out: "", err: "no such token\n" });
    await s.cli(["take", T, "--as", "alice"]);
    expect(await s.cli(["check", T, "--as", "alice", "--fence", "0"])).toEqual({ code: 0, out: "current (fence 0)\n", err: "" });
    expect(await s.cli(["check", T, "--as", "alice", "--fence", "1"])).toEqual({ code: 1, out: "", err: "stale: held by alice, fence 0\n" });
    expect(await s.cli(["check", T, "--as", "bob", "--fence", "0"])).toEqual({ code: 1, out: "", err: "stale: held by alice, fence 0\n" });

    await s.cli(["pass", T, "@bob", "--as", "alice"]);
    // Delivered but not confirmed: nobody is current yet.
    expect((await s.cli(["check", T, "--as", "bob", "--fence", "1"])).code).toBe(1);
    await s.cli(["take", T, "--as", "bob"]);
    expect(await s.cli(["check", T, "--as", "bob", "--fence", "1"])).toEqual({ code: 0, out: "current (fence 1)\n", err: "" });
    expect(await s.cli(["check", T, "--as", "alice", "--fence", "0"])).toEqual({ code: 1, out: "", err: "stale: held by bob, fence 1\n" });
    expect((await s.cli(["status", T])).out).toContain("fence: 1\n");
  });

  it("check: a released token is never current, not even for the releaser", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    await s.cli(["pass", T, "--as", "alice"]);
    expect(await s.cli(["check", T, "--as", "alice", "--fence", "0"])).toEqual({ code: 1, out: "", err: "stale: released, holder alice, fence 0\n" });
  });

  it("check uses --as over BATON_AS, and BATON_AS alone", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    expect((await s.cli(["check", T, "--fence", "0"], { BATON_AS: "alice" })).code).toBe(0);
    expect((await s.cli(["check", T, "--fence", "0", "--as", "bob"], { BATON_AS: "alice" })).code).toBe(1);
    expect((await s.cli(["check", T, "--fence=0", "--as=alice"])).code).toBe(0);
  });

  it("an old received that is no longer true is lost, and the CLI needs no second request to know", async () => {
    const s = await boot();
    const ci = { GITHUB_RUN_ID: "7" };
    expect((await s.cli(["take", T, "--as", "alice"], ci)).code).toBe(0);
    expect((await s.cli(["pass", T, "@bob", "--as", "alice"], ci)).code).toBe(0);
    s.calls.length = 0;
    const again = await s.cli(["take", T, "--as", "alice"], ci);
    expect(again).toEqual({ code: 1, out: "", err: "lost: held by bob (not confirmed yet)\n" });
    expect(s.calls).toEqual(["POST /api/take"]);
    // And a take that holds needs only the one request too.
    s.calls.length = 0;
    await s.cli(["take", T, "--as", "bob"]);
    expect(s.calls).toEqual(["POST /api/take"]);
  });

  it("GITHUB_OUTPUT gets fence=<n> when the take holds the token, and nothing otherwise", async () => {
    const s = await boot();
    const written: [string, string][] = [];
    const appendFile: RunOptions["appendFile"] = (path, text) => void written.push([path, text]);
    const env = { GITHUB_OUTPUT: "/tmp/github-output" };
    await s.cli(["take", T, "--as", "alice"], env, undefined, { appendFile });
    expect(written).toEqual([["/tmp/github-output", "fence=0\n"]]);
    await s.cli(["take", T, "--as", "alice"], env, undefined, { appendFile });
    expect(written.at(-1)).toEqual(["/tmp/github-output", "fence=0\n"]);
    written.length = 0;
    // Queued, lost, refused, and a status or a check, write nothing.
    await s.cli(["take", T, "--as", "bob"], env, undefined, { appendFile });
    await s.cli(["pass", T, "@bob", "--as", "alice"], env, undefined, { appendFile });
    await s.cli(["status", T], env, undefined, { appendFile });
    await s.cli(["check", T, "--as", "alice", "--fence", "0"], env, undefined, { appendFile });
    expect(written).toEqual([]);
    await s.cli(["take", T, "--as", "bob"], env, undefined, { appendFile });
    expect(written).toEqual([["/tmp/github-output", "fence=1\n"]]);
    // Without GITHUB_OUTPUT, nothing is written.
    written.length = 0;
    await s.cli(["take", T, "--as", "bob"], {}, undefined, { appendFile });
    expect(written).toEqual([]);
  });

  it("if GITHUB_OUTPUT cannot be written, exit 2 (the job must not go on without its fence)", async () => {
    const s = await boot();
    const r = await s.cli(["take", T, "--as", "alice"], { GITHUB_OUTPUT: "/nope/out" }, undefined, {
      appendFile: () => {
        throw new Error("EACCES");
      },
    });
    expect(r.code).toBe(2);
    expect(r.err).toContain("GITHUB_OUTPUT");
  });
});

describe("cli: release (pass without a name)", () => {
  it("with someone in the queue, it goes to the head of the queue", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    await s.cli(["take", T, "--as", "bob"]);
    await s.cli(["take", T, "--as", "carol"]);
    expect(await s.cli(["pass", T, "--as", "alice"])).toEqual({ code: 0, out: "passed to bob\n", err: "" });
    const status = await s.cli(["status", T]);
    expect(status.out).toContain("holder: bob (delivered)");
    expect(status.out).toContain("queue: carol");
    // The named holder confirms it with a take.
    expect(await s.cli(["take", T, "--as", "bob"])).toEqual({ code: 0, out: "received (fence 1)\n", err: "" });
  });

  it("with nobody waiting, it lets go, and the next caller to take it receives it", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    expect(await s.cli(["pass", T, "--as", "alice"])).toEqual({ code: 0, out: "released\n", err: "" });
    const status = await s.cli(["status", T]);
    expect(status.out).toBe("holder: alice (released)\nfence: 0\nheld for: 0m 0s\nleft: 0m 0s\nqueue: empty\n");
    expect(await s.cli(["take", T, "--as", "bob"])).toEqual({ code: 0, out: "received (fence 1)\n", err: "" });
    // Whoever comes next is queued behind bob.
    expect(await s.cli(["take", T, "--as", "carol"])).toEqual({ code: 1, out: "queued (1)\n", err: "" });
  });

  it("the caller who released it is told they lost it, and does not deploy", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    await s.cli(["pass", T, "--as", "alice"]);
    expect(await s.cli(["take", T, "--as", "alice"])).toEqual({ code: 1, out: "", err: "lost: you released it\n" });
    // Once someone else holds it, the old holder is simply queued.
    await s.cli(["take", T, "--as", "bob"]);
    expect(await s.cli(["take", T, "--as", "alice"])).toEqual({ code: 1, out: "queued (1)\n", err: "" });
  });

  it("a release by someone who is not the holder, or on an unknown token, is refused with exit 1", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    expect(await s.cli(["pass", T, "--as", "bob"])).toEqual({ code: 1, out: "", err: "refused: not-holder\n" });
    expect(await s.cli(["pass", "deploy:none", "--as", "alice"])).toEqual({ code: 1, out: "", err: "refused: no-such-token\n" });
    expect((await s.cli(["status", T])).out).toContain("holder: alice (held)");
  });

  it("a release sends no `to`, and a named pass sends one", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    await s.cli(["pass", T, "--as", "alice"]);
    await s.cli(["take", T, "--as", "bob"]);
    await s.cli(["pass", T, "@carol", "--as", "bob"]);
    const passes = s.bodies.filter((b) => b.url.endsWith("/api/pass")).map((b) => Object.keys(b.body).sort());
    expect(passes).toEqual([["as", "key", "token"], ["as", "key", "to", "token"]]);
  });

  it("in GitHub Actions, a release and a named pass of one run have different keys, and a re-run of a release changes nothing", async () => {
    const s = await boot();
    const ci = { GITHUB_RUN_ID: "99" };
    await s.cli(["take", T, "--as", "ci:web-99"], ci);
    expect(await s.cli(["pass", T, "--as", "ci:web-99"], ci)).toEqual({ code: 0, out: "released\n", err: "" });
    expect(await s.cli(["pass", T, "--as", "ci:web-99"], ci)).toEqual({ code: 0, out: "released\n", err: "" });
    await s.cli(["pass", T, "@alice", "--as", "ci:web-99"], ci);
    const keys = s.bodies.filter((b) => b.url.endsWith("/api/pass")).map((b) => b.body.key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("a later run, with its own name, takes what an earlier run released", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "ci:web-1"], { GITHUB_RUN_ID: "1" });
    expect((await s.cli(["pass", T, "--as", "ci:web-1"], { GITHUB_RUN_ID: "1" })).out).toBe("released\n");
    expect(await s.cli(["take", T, "--as", "ci:web-2"], { GITHUB_RUN_ID: "2" })).toEqual({ code: 0, out: "received (fence 1)\n", err: "" });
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
    let sends = 0;
    const flaky: typeof fetch = async (input, init) => {
      if (init?.body) {
        sends++;
        s.bodies.push({ url: String(input), body: JSON.parse(String(init.body)) });
        if (sends < 3) throw new TypeError("fetch failed");
      }
      return fetch(input, init);
    };
    const r = await s.cli(["take", T, "--as", "alice"], {}, flaky);
    expect(r).toEqual({ code: 0, out: "received (fence 0)\n", err: "" });
    expect(s.bodies).toHaveLength(3);
    expect(new Set(s.bodies.map((b) => b.body.key)).size).toBe(1);

    // Three failures in a row: three tries with one key, then exit 2.
    s.bodies.length = 0;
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
    for (let i = 0; i < 3; i++) expect(await s.cli(["take", T, "--as", "ci:web"], ci)).toEqual({ code: 0, out: "received (fence 0)\n", err: "" });
    const status = await s.cli(["status", T]);
    expect(status.out).toContain("holder: ci:web (held)");
    expect(status.out).toContain("queue: empty");
  });

  it("the same attempt of a job that is queued does not queue twice, and keeps its first answer", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    const ci = { GITHUB_RUN_ID: "8", GITHUB_RUN_ATTEMPT: "1" };
    for (let i = 0; i < 3; i++) expect(await s.cli(["take", T, "--as", "bob"], ci)).toEqual({ code: 1, out: "queued (1)\n", err: "" });
    expect((await s.cli(["status", T])).out).toContain("queue: bob\n");
  });

  it("a re-run (a new attempt) of a job that was queued gets through once it has been passed the token", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    const first = { GITHUB_RUN_ID: "8", GITHUB_RUN_ATTEMPT: "1" };
    const rerun = { GITHUB_RUN_ID: "8", GITHUB_RUN_ATTEMPT: "2" };
    expect(await s.cli(["take", T, "--as", "ci:web"], first)).toEqual({ code: 1, out: "queued (1)\n", err: "" });
    await s.cli(["pass", T, "@ci:web", "--as", "alice"]);
    // The first attempt, sent again, still gets its recorded answer: it queued.
    expect(await s.cli(["take", T, "--as", "ci:web"], first)).toEqual({ code: 1, out: "queued (1)\n", err: "" });
    // The re-run has a new key, so it is decided against the token as it is now.
    expect(await s.cli(["take", T, "--as", "ci:web"], rerun)).toEqual({ code: 0, out: "received (fence 1)\n", err: "" });
  });

  it("a re-run of a job that is queued does not queue twice, and a re-run of the holder does not take twice", async () => {
    const s = await boot();
    await s.cli(["take", T, "--as", "alice"]);
    for (const attempt of ["1", "2", "3"]) {
      expect(await s.cli(["take", T, "--as", "bob"], { GITHUB_RUN_ID: "8", GITHUB_RUN_ATTEMPT: attempt })).toEqual({ code: 1, out: "queued (1)\n", err: "" });
      expect(await s.cli(["take", T, "--as", "alice"], { GITHUB_RUN_ID: "9", GITHUB_RUN_ATTEMPT: attempt })).toEqual({ code: 0, out: "already holding (fence 0)\n", err: "" });
    }
    const status = await s.cli(["status", T]);
    expect(status.out).toContain("fence: 0\n");
    expect(status.out).toContain("queue: bob\n");
  });

  it("the key differs between attempts and is the same within one", async () => {
    const s = await boot();
    for (const attempt of ["1", "1", "2"]) await s.cli(["take", T, "--as", "alice"], { GITHUB_RUN_ID: "5", GITHUB_RUN_ATTEMPT: attempt });
    const keys = s.bodies.map((b) => b.body.key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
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
