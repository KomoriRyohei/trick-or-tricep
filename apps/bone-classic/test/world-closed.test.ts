import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planBone, type ApiRequest } from "../src/http/api.ts";

const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), "utf8");
const req = (method: string, path: string, query = "", body?: unknown): ApiRequest => ({ method, path, query: new URLSearchParams(query), body: async () => (body === undefined ? "" : JSON.stringify(body)) });

describe("P60: nothing is fabricated in the world arena (requirements 20.13)", () => {
  it("is built by hosts that do not pass an eligibility rule: the world belt is written by the rule of shared/eligible.ts and nothing else", () => {
    for (const file of ["../server.ts", "../../edge/src/arena-object.ts", "../../edge/src/worker.ts", "../../edge/src/router.ts", "../../host/src/index.ts"]) {
      let text = "";
      try {
        text = read(file);
      } catch {
        continue; // a host file that does not exist here has nothing to check
      }
      expect(text, file).not.toMatch(/eligibility\s*[:=(]/);
      expect(text, file).not.toMatch(/eligible\s*:\s*\(/);
    }
    // the arena has the seam, and its default is the real rule
    const arena = read("../src/game/arena.ts");
    expect(arena).toMatch(/options\.eligibility \?\? isEligible/);
  });

  it("has no route that writes the belt, the hall or the record: only a shout does, and a typed shout and the preview are refused in the world", async () => {
    for (const path of ["/api/belt", "/api/hall", "/api/record", "/api/seed", "/api/admin", "/api/reset", "/api/import", "/api/champion", "/api/season"]) {
      for (const method of ["POST", "PUT", "GET"]) {
        const plan = await planBone(req(method, path, "", { score: 100, name: "Fake", shout: "made up" }));
        expect(plan, `${method} ${path}`).toEqual({ reply: { status: 404, body: { error: "not found" } } });
      }
    }
    const typed = await planBone(req("POST", "/api/shout", "", { me: "ann", seat: "s", key: "k", fence: 1, text: "made up words here", loud: 99, typed: true }));
    expect(typed).toEqual({ reply: { status: 403, body: { error: "typed-not-allowed" } } });
    const preview = await planBone(req("POST", "/api/judge-preview", "arena=world", { text: "made up words here" }));
    expect(preview).toEqual({ reply: { status: 404, body: { error: "not found" } } });
  });

  it("refuses a shout body with any key that could carry a score, a total, a belt, a hall entry, a record line, a call or a season", async () => {
    for (const extra of ["score", "total", "belt", "hall", "record", "call", "entered", "eligible", "parts", "season", "took"]) {
      const plan = await planBone(req("POST", "/api/shout", "", { me: "ann", seat: "s", key: "k", fence: 1, text: "your ribs are a harp", loud: 50, [extra]: 100 }));
      expect(plan, extra).toEqual({ reply: { status: 400, body: { error: "bad request" } } });
    }
  });

  it("takes no season from a request: the query and the body have no say in which world they reach", async () => {
    const plan = await planBone(req("GET", "/api/state", "me=ann&season=2"));
    expect("arena" in plan && plan.arena === "world" && plan.world).toBe(true);
    const named = await planBone(req("GET", "/api/state", "me=ann&arena=e2e-x&season=2"));
    expect("arena" in named && named.arena === "e2e-x").toBe(true);
  });
});
