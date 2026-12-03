import { afterEach, describe, expect, it } from "vitest";
import { race } from "../demo/race.ts";
import { startServer } from "../server.ts";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

describe("demo/race.ts", () => {
  it("two callers taking the same free token at the same instant: one received, one queued (1)", async () => {
    const s = await startServer({ port: 0, log: () => {} });
    closers.push(s.close);
    const env = { BATON_URL: s.url };
    const at = Date.now() + 150;
    const [a, b] = await Promise.all([
      race(["--as", "alice", "--at", String(at), "--token", "deploy:demo"], env),
      race(["--as", "bob", "--at", String(at), "--token", "deploy:demo"], env),
    ]);
    const lines = [a.line, b.line].sort();
    const winner = lines.find((l) => l.endsWith(": received (fence 0)"));
    const loser = lines.find((l) => l.endsWith(": queued (1)"));
    expect(winner).toBeDefined();
    expect(loser).toBeDefined();
    expect(new Set([winner!.split(":")[0], loser!.split(":")[0]])).toEqual(new Set(["alice", "bob"]));
    expect([a.code, b.code].sort()).toEqual([0, 1]);
  });

  it("waits for the given instant", async () => {
    const s = await startServer({ port: 0, log: () => {} });
    closers.push(s.close);
    const at = Date.now() + 300;
    const r = await race(["--as", "alice", "--at", String(at)], { BATON_URL: s.url });
    expect(Date.now()).toBeGreaterThanOrEqual(at);
    expect(r).toEqual({ code: 0, line: "alice: received (fence 0)" });
  });

  it("rejects wrong arguments with exit 2 and does not touch the server", async () => {
    expect((await race([], {})).code).toBe(2);
    expect((await race(["--as", "alice", "--at", "soon"], {})).code).toBe(2);
    expect((await race(["--as", "alice", "--other", "x"], {})).code).toBe(2);
  });
});
