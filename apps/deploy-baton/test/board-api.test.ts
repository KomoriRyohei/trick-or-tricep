import { describe, expect, it } from "vitest";
import { handleBaton, planBaton, type ApiRequest } from "../src/api.ts";
import { createBaton } from "../src/baton.ts";
import { DEMO_TOKEN } from "../src/board.ts";
import { boardPage } from "../src/board-page.ts";

/** The board's way of asking (`board=1`) and the demo targets, at the level of the shared request logic. */

const T0 = 1_700_000_000_000;
const req = (method: string, path: string, body?: unknown): ApiRequest => {
  const [p, q = ""] = path.split("?");
  return { method, path: p!, query: new URLSearchParams(q), body: async () => (body === undefined ? "" : JSON.stringify(body)) };
};
const make = () => {
  const baton = createBaton({ now: () => T0 });
  const ask = (method: string, path: string, body?: unknown) => handleBaton(baton, () => {}, req(method, path, body));
  return { baton, ask };
};

describe("board=1", () => {
  it("answers a token that does not exist 200 free, and the same request without board=1 stays a 404", async () => {
    const { ask } = make();
    expect(await ask("GET", "/api/status?token=deploy:new")).toEqual({ status: 404, body: { error: "no-such-token" } });
    expect(await ask("GET", "/api/status?token=deploy:new&board=1")).toEqual({ status: 200, body: { result: "free" } });
  });

  it("changes nothing else: a token that exists, and a token that is not an id", async () => {
    const { ask } = make();
    await ask("POST", "/api/take", { token: "deploy:web", as: "ann", key: "k1" });
    const plain = await ask("GET", "/api/status?token=deploy:web");
    expect(plain.status).toBe(200);
    expect(await ask("GET", "/api/status?token=deploy:web&board=1")).toEqual(plain);
    expect(await ask("GET", "/api/status?token=" + encodeURIComponent("a b") + "&board=1")).toEqual({ status: 400, body: { error: "bad-input" } });
    // Any other value of board is not the board.
    expect((await ask("GET", "/api/status?token=deploy:new&board=2")).status).toBe(404);
  });
});

describe("the board page", () => {
  it("has an inline favicon, a link to the demo target, the one-line note that its callers are simulated, and asks every 10 seconds", () => {
    const page = boardPage("https://example.test/baton");
    expect(page).toContain('<link rel="icon" href="data:image/svg+xml,');
    expect(page).toContain('href="?token=demo:loop">watch a demo target</a>');
    expect(page).toContain('id="demoNote" hidden');
    expect(page).toContain("simulated");
    expect(page).toContain("<code>deploy:web</code> is the real one");
    expect(page).toContain("every 10 seconds");
    expect(page).not.toContain("every 5 seconds");
    expect(page).toContain("received (fence N)");
    // The no-script link asks the way the board does, so a free target is a 200 and not a 404.
    expect(page).toContain('href="https://example.test/baton/api/status?token=deploy:web&amp;board=1"');
    // A delivered baton's clock has its own label (client side), so the page has a place for it.
    expect(page).toContain('id="leftLabel"');
  });
});

describe("demo targets", () => {
  it("refuses a take or a pass on any demo:* token with a reason, and creates nothing", async () => {
    const { baton, ask } = make();
    for (const token of [DEMO_TOKEN, "demo:other"]) {
      const take = await ask("POST", "/api/take", { token, as: "ann", key: "k1" });
      expect(take.status).toBe(403);
      expect(take.body).toMatchObject({ error: "demo-token" });
      expect(String((take.body as { reason: string }).reason)).toContain("deploy:web");
      const pass = await ask("POST", "/api/pass", { token, as: "ann", key: "k2" });
      expect([pass.status, (pass.body as { error: string }).error]).toEqual([403, "demo-token"]);
      expect(await baton.status(token)).toEqual({ error: "no-such-token" });
    }
  });

  it("a demo token other than demo:loop does not exist, and is answered without a store", async () => {
    const plan = await planBaton(req("GET", "/api/status?token=demo:other&board=1"), () => {});
    expect(plan).toEqual({ reply: { status: 200, body: { result: "free" } } });
    const plain = await planBaton(req("GET", "/api/status?token=demo:other"), () => {});
    expect(plain).toEqual({ reply: { status: 404, body: { error: "no-such-token" } } });
  });

  it("demo:loop itself is read like any token", async () => {
    const plan = await planBaton(req("GET", `/api/status?token=${DEMO_TOKEN}`), () => {});
    expect("token" in plan && plan.token).toBe(DEMO_TOKEN);
  });
});
