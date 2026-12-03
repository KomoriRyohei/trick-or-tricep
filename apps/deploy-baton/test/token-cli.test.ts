import { createCallerAuth } from "@one-baton/kit";
import { afterEach, describe, expect, it } from "vitest";
import { run, type RunOptions } from "../src/cli.ts";
import { startServer } from "../server.ts";
import { SECRET, T0 } from "./support/team.ts";

/** `baton token issue`, `baton token inspect`, and the CLI with a team token (Requirement 21). */

const opts = { now: () => T0, sleep: async () => {} };
const env = { BATON_AUTH_SECRETS: SECRET };
const verifier = createCallerAuth({ secrets: [SECRET], now: () => T0 });

describe("baton token issue", () => {
  it("prints only the token on stdout and a note on stderr, and the token verifies to the claims", async () => {
    const r = await run(["token", "issue", "--team", "acme", "--name", "ana", "--kind", "person", "--days", "7", "--scope", "deploy:", "--scope=release:,hotfix:"], env, fetch, opts);
    expect(r.code).toBe(0);
    const token = r.out.trim();
    expect(r.out.split("\n").filter(Boolean)).toHaveLength(1);
    expect(verifier.verify(token)).toEqual({
      ok: true,
      caller: { team: "acme", name: "ana", kind: "person", scope: ["deploy:", "release:", "hotfix:"], expiresAt: T0 + 7 * 86_400_000 },
    });
    expect(r.err).toContain("acme/ana");
    expect(r.err).toContain("Shown once");
    expect(r.err).not.toContain(token);
  });

  it("defaults to 30 days and no scope; the first secret signs and all verify", async () => {
    const r = await run(["token", "issue", "--team", "acme", "--name", "ci:web", "--kind", "ci"], { BATON_AUTH_SECRETS: `${SECRET}, second-secret-0123456789` }, fetch, opts);
    expect(verifier.verify(r.out.trim())).toEqual({ ok: true, caller: { team: "acme", name: "ci:web", kind: "ci", expiresAt: T0 + 30 * 86_400_000 } });
  });

  it("exits 2 with a reason, and prints no token, for each mistake", async () => {
    const good = ["token", "issue", "--team", "acme", "--name", "ana", "--kind", "person"];
    const without = (flag: string) => good.filter((_, i) => !(good[i] === flag || good[i - 1] === flag));
    const cases: [string[], Record<string, string>, RegExp][] = [
      [good, {}, /BATON_AUTH_SECRETS is not set/],
      [good, { BATON_AUTH_SECRETS: "short" }, /at least 16/],
      [[...good, "--days", "0"], env, /--days/],
      [[...good, "--days", "3651"], env, /--days/],
      [[...good, "--days", "x"], env, /--days/],
      [without("--kind"), env, /--team, --name and --kind/],
      [["token", "issue", "--team", "playground", "--name", "ana", "--kind", "person"], env, /playground/],
      [["token", "issue", "--team", "Acme", "--name", "ana", "--kind", "person"], env, /team/],
      [["token", "issue", "--team", "acme", "--name", "a b", "--kind", "person"], env, /name/],
      [["token", "issue", "--team", "acme", "--name", "ana", "--kind", "robot"], env, /kind/],
      [[...good, "--bogus", "1"], env, /unknown option/],
      [["token"], env, /issue or inspect/],
      [["token", "mint"], env, /unknown token command/],
    ];
    for (const [args, e, why] of cases) {
      const r = await run(args, e, fetch, opts);
      expect([args.join(" "), r.code]).toEqual([args.join(" "), 2]);
      expect(r.out).toBe("");
      expect(r.err).toMatch(why);
    }
  });

  it("calls no server and writes no file", async () => {
    const calls: string[] = [];
    const watching: typeof fetch = async (input) => {
      calls.push(String(input));
      throw new Error("no network in token issue");
    };
    const r = await run(["token", "issue", "--team", "acme", "--name", "ana", "--kind", "agent"], env, watching, { ...opts, appendFile: () => calls.push("file") });
    expect(r.code).toBe(0);
    expect(calls).toEqual([]);
  });
});

describe("baton token inspect", () => {
  it("prints the claims, says the signature is not checked, and works without any secret", async () => {
    const token = verifier.issue({ team: "acme", name: "kiro-agent", kind: "agent", expiresAt: T0 + 1000, scope: ["deploy:"] });
    const r = await run(["token", "inspect", token], {}, fetch, opts);
    expect(r).toEqual({
      code: 0,
      out: `team: acme\nname: kiro-agent\nkind: agent\nexpires: ${new Date(T0 + 1000).toISOString()}\nscope: deploy:\nsignature not checked (this command has no secrets)\n`,
      err: "",
    });
  });

  it("says when a token has expired, and exits 1 for a string that is not a token", async () => {
    const old = verifier.issue({ team: "acme", name: "ana", kind: "person", expiresAt: T0 - 1 });
    expect((await run(["token", "inspect", old], {}, fetch, opts)).out).toContain("(expired)");
    expect(await run(["token", "inspect", "hello"], {}, fetch, opts)).toEqual({ code: 1, out: "", err: "not a baton token (it looks like obk_v1.<claims>.<mac>)\n" });
    expect((await run(["token", "inspect"], {}, fetch, opts)).code).toBe(2);
  });
});

describe("the CLI with a team token", () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    while (closers.length) await closers.pop()!();
  });

  async function boot() {
    const s = await startServer({ port: 0, now: () => T0, log: () => {}, secrets: [SECRET] });
    closers.push(s.close);
    const cli = (args: string[], e: Record<string, string> = {}, options: RunOptions = {}) => run(args, { BATON_URL: s.url, ...e }, fetch, { ...opts, ...options });
    return { ...s, cli };
  }
  const tokenOf = (name: string, kind: "person" | "ci" | "agent" = "person", team = "acme") => verifier.issue({ team, name, kind });

  it("takes the name from the token: --as is not needed, and it must match if given", async () => {
    const s = await boot();
    const ana = tokenOf("ana");
    expect(await s.cli(["take", "deploy:web"], { BATON_TOKEN: ana })).toEqual({ code: 0, out: "received (fence 0)\n", err: "" });
    expect((await s.cli(["take", "deploy:web", "--as", "ANA"], { BATON_TOKEN: ana })).out).toBe("already holding (fence 0)\n");
    expect((await s.cli(["take", "deploy:web"], { BATON_TOKEN: ana, BATON_AS: "ana" })).code).toBe(0);

    const wrong = await s.cli(["take", "deploy:web", "--as", "ben"], { BATON_TOKEN: ana });
    expect(wrong.code).toBe(2);
    expect(wrong.err).toContain("does not match the name in the token");
  });

  it("sends the token on every command, and two teams have two batons", async () => {
    const s = await boot();
    const headers: (string | null)[] = [];
    const recording: typeof fetch = async (input, init) => {
      headers.push(new Headers(init?.headers).get("authorization"));
      return fetch(input, init);
    };
    const ana = tokenOf("ana");
    const zed = tokenOf("zed", "person", "zeta");
    const go = (args: string[], token: string) => run(args, { BATON_URL: s.url, BATON_TOKEN: token }, recording, opts);
    expect((await go(["take", "deploy:web"], ana)).out).toBe("received (fence 0)\n");
    expect((await go(["take", "deploy:web"], zed)).out).toBe("received (fence 0)\n");
    expect((await go(["status", "deploy:web"], ana)).out).toContain("holder: ana");
    expect((await go(["check", "deploy:web", "--fence", "0"], zed)).out).toBe("current (fence 0)\n");
    expect((await go(["pass", "deploy:web"], ana)).out).toBe("released\n");
    expect(headers.every((h) => h !== null && h.startsWith("Bearer obk_v1."))).toBe(true);
  });

  it("reads the token from --token-file, which wins over BATON_TOKEN", async () => {
    const s = await boot();
    const ana = tokenOf("ana");
    const read = (path: string) => (path === "/secret/ana.token" ? `${ana}\n` : "");
    const r = await s.cli(["take", "deploy:web", "--token-file", "/secret/ana.token"], { BATON_TOKEN: tokenOf("ben") }, { readFile: read });
    expect(r.out).toBe("received (fence 0)\n");
    expect((await s.cli(["status", "deploy:web", "--token-file", "/nope"], {}, { readFile: () => { throw new Error("ENOENT"); } })).code).toBe(2);
    expect((await s.cli(["status", "deploy:web", "--token-file", "/empty"], {}, { readFile: () => "\n" })).err).toContain("empty");
  });

  it("exits 2 for a token that is not shaped like one, and sends nothing", async () => {
    const s = await boot();
    const r = await s.cli(["take", "deploy:web"], { BATON_TOKEN: "not-a-token" });
    expect(r.code).toBe(2);
    expect(r.err).toContain("not a baton token");
    // Nothing was sent: the server has no baton.
    expect((await fetch(`${s.url}/api/status?token=deploy:web`)).status).toBe(404);
  });

  it("prints a refusal with its reason, exit 1", async () => {
    const s = await boot();
    const forged = verifier.issue({ team: "acme", name: "ana", kind: "person" }).replace(/.$/, (c) => (c === "0" ? "1" : "0"));
    expect(await s.cli(["take", "deploy:web"], { BATON_TOKEN: forged })).toEqual({ code: 1, out: "", err: "refused: unauthorized (bad-signature)\n" });
    const expired = verifier.issue({ team: "acme", name: "ana", kind: "person", expiresAt: T0 });
    expect((await s.cli(["status", "deploy:web"], { BATON_TOKEN: expired })).err).toBe("refused: unauthorized (expired)\n");
    const scoped = verifier.issue({ team: "acme", name: "ci", kind: "ci", scope: ["deploy:"] });
    expect((await s.cli(["take", "release:web"], { BATON_TOKEN: scoped })).err).toBe("refused: forbidden (out-of-scope)\n");
  });

  it("without a token the CLI is what it was: the name from --as", async () => {
    const s = await boot();
    expect((await s.cli(["take", "deploy:web", "--as", "ana"])).out).toBe("received (fence 0)\n");
    const noName = await s.cli(["take", "deploy:web"]);
    expect(noName.code).toBe(2);
    expect(noName.err).toContain("who are you?");
  });
});
