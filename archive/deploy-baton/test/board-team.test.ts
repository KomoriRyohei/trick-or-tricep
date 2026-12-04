import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { boardView, kindLabel, withKind } from "../src/board.ts";
import { boardPage } from "../src/board-page.ts";
import { bearer, makeApi, SECRET } from "./support/team.ts";

/** The board with a team token (Requirement 22). */

describe("boardView with a team", () => {
  it("shows the team and the kind of each name, in words", async () => {
    const api = makeApi({ secrets: [SECRET] });
    const ana = api.issue("acme", "ana", "person");
    const ci = api.issue("acme", "ci:web", "ci");
    const bot = api.issue("acme", "kiro-agent", "agent");
    for (const [t, as] of [[ana, "ana"], [ci, "ci:web"], [bot, "kiro-agent"]] as const) {
      await api.ask("POST", "/api/take", { token: "deploy:web", as, key: `k-${as}` }, bearer(t));
    }
    const answer = (await api.ask("GET", "/api/status?token=deploy:web&board=1", undefined, bearer(ana))).body;
    const view = boardView(answer, 0);
    expect(view.kind).toBe("held");
    expect(view.team).toBe("acme");
    expect(view.denied).toBeNull();
    expect(withKind(view.holder!, view.kinds)).toBe("ana (a person)");
    expect(view.queue.map((n) => withKind(n, view.kinds))).toEqual(["ci:web (a CI job)", "kiro-agent (an agent)"]);
  });

  it("knows the team of a token nobody has taken yet, and has none without a team token", () => {
    expect(boardView({ result: "free", team: "acme", kinds: {} }, 0)).toMatchObject({ kind: "free", team: "acme" });
    expect(boardView({ result: "free" }, 0)).toMatchObject({ kind: "free", team: null, kinds: {}, denied: null });
  });

  it("says a refused token in one line and never shows it as a board", () => {
    expect(boardView({ error: "unauthorized", reason: "expired" }, 0)).toMatchObject({ kind: "unreadable", denied: "unauthorized (expired)", holder: null });
    expect(boardView({ error: "forbidden", reason: "out-of-scope" }, 0).denied).toBe("forbidden (out-of-scope)");
    expect(boardView({ error: "unauthorized" }, 0).denied).toBe("unauthorized");
  });

  it("reads team and kinds only if they have the expected shape, and a name like `constructor` finds no kind", () => {
    const status = { result: "status", holder: "constructor", state: "held", version: 0, fence: 0, heldForMs: 1, leftMs: 1, expired: false, queue: [] };
    const view = boardView({ ...status, team: "Bad Team", kinds: { ana: "wizard", ben: "ci" } }, 0);
    expect(view.team).toBeNull();
    expect({ ...view.kinds }).toEqual({});
    const withTeam = boardView({ ...status, team: "acme", kinds: { ana: "wizard", ben: "ci" } }, 0);
    expect({ ...withTeam.kinds }).toEqual({ ben: "ci" });
    expect(withKind("constructor", withTeam.kinds)).toBe("constructor");
  });

  it("does not throw for any value, with or without the new fields", () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), fc.anything(), (a, team, kinds) => {
        boardView(a, 0);
        boardView({ result: "free", team, kinds }, 0);
        boardView({ result: "status", holder: "a", state: "held", fence: 0, heldForMs: 0, leftMs: 0, team, kinds }, 0);
      }),
    );
  });

  it("has words for the three kinds, and no icons", () => {
    expect([kindLabel("person"), kindLabel("ci"), kindLabel("agent")]).toEqual(["a person", "a CI job", "an agent"]);
  });
});

describe("the board page with team tokens", () => {
  it("is exactly today's page when the option is not given or false", () => {
    const today = boardPage("https://example.test/baton");
    expect(boardPage("https://example.test/baton", {})).toBe(today);
    expect(boardPage("https://example.test/baton", { teams: false })).toBe(today);
    expect(today).not.toContain("teamToken");
  });

  it("with team tokens: one password field and the playground note, and still no control that writes", () => {
    const page = boardPage("https://example.test/baton", { teams: true });
    expect(page.match(/<input\b/g)).toHaveLength(1);
    expect(page).toContain('id="teamToken" type="password"');
    expect(page).toContain("open playground");
    expect(page).toContain("anyone can take any name");
    expect(page).not.toMatch(/<(button|form|textarea|select)\b/);
    expect(page).not.toMatch(/method=["']?post/i);
  });
});

describe("the board's script keeps the token in memory only", () => {
  const script = readFileSync(new URL("../src/board-client.ts", import.meta.url), "utf8");

  it("never writes the token to storage, a cookie or the address, and sends it only as the Authorization header", () => {
    expect(script).not.toMatch(/localStorage|sessionStorage|document\.cookie|history\.(push|replace)State|indexedDB/);
    expect(script).not.toMatch(/location\.(search|hash|href)\s*=/);
    expect(script).toContain("authorization: `Bearer ${teamToken}`");
    // The only request the script makes is the read of the status, and it is a GET.
    expect([...script.matchAll(/fetch\(/g)]).toHaveLength(1);
    expect(script).not.toMatch(/method:\s*["']POST/i);
    // The field is cleared as soon as its value is read.
    expect(script).toContain('tokenField.value = ""');
  });
});
