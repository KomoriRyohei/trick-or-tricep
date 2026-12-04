import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBoneHandler } from "../server.ts";
import { DEFAULT_SEASON, WORLD, arenaKey, validArena, worldSeason } from "../src/shared/params.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const validSeason = fc.stringMatching(/^[A-Za-z0-9-]{1,16}$/);
const namedArena = fc.stringMatching(/^[A-Za-z0-9-]{1,32}$/).filter((a) => a !== WORLD);

describe("P59: the seasons of the world arena", () => {
  it("is season 1 by default, for no season, and for a season that is not valid, and that is the key the world always had", () => {
    expect(DEFAULT_SEASON).toBe("1");
    expect(arenaKey(WORLD)).toBe("world");
    expect(arenaKey(WORLD, undefined)).toBe("world");
    expect(arenaKey(WORLD, "1")).toBe("world");
    for (const bad of ["", "has space", "a:b", "x".repeat(17), "../etc", "é", 2, null, {}]) expect(arenaKey(WORLD, bad), String(bad)).toBe("world");
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        expect(worldSeason(raw)).toMatch(/^[A-Za-z0-9-]{1,16}$/);
        if (typeof raw !== "string" || !/^[A-Za-z0-9-]{1,16}$/.test(raw)) expect(worldSeason(raw)).toBe("1");
      }),
      { numRuns: runs },
    );
  });

  it("gives every other valid season a key of its own, different from every other season's and from every arena's", () => {
    fc.assert(
      fc.property(validSeason, validSeason, namedArena, (a, b, arena) => {
        const ka = arenaKey(WORLD, a);
        const kb = arenaKey(WORLD, b);
        expect(ka === kb).toBe(a === b);
        if (a !== "1") expect(ka).toBe(`world:s${a}`);
        expect(validArena(ka)).toBe(ka === "world"); // no named arena can have the key of a season: ":" is not allowed in an id
        expect(arenaKey(arena, a)).toBe(arena);
      }),
      { numRuns: runs },
    );
  });

  it("leaves named arenas as they are, whatever the season", () => {
    fc.assert(
      fc.property(namedArena, fc.anything(), (arena, season) => {
        expect(arenaKey(arena, season)).toBe(arena);
      }),
      { numRuns: runs },
    );
  });

  it("serves the world of a season of its own in the Node host, from the option or the environment, and shows nothing about it", async () => {
    const serve = async (options: Parameters<typeof createBoneHandler>[0]) => {
      const server = createServer(createBoneHandler(options));
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      return { base, close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }) };
    };
    const one = await serve({ worldSeason: "7" });
    try {
      const take = await fetch(`${one.base}/api/take`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ me: "ann", seat: "s1", key: "k1", name: "Ann" }) });
      expect((await take.json()).result).toBe("received");
      const state = await (await fetch(`${one.base}/api/state?me=viewer`)).json();
      expect(state.record.some((r: { text: string }) => /^claim:/.test(r.text))).toBe(true);
      expect(JSON.stringify(state)).not.toMatch(/season/i);
      const page = await (await fetch(`${one.base}/`)).text();
      expect(page).not.toMatch(/season/i);
    } finally {
      await one.close();
    }
    // a host of another season starts with a clean world, and a bad season is season 1
    for (const season of ["8", "bad season!"]) {
      const other = await serve({ worldSeason: season });
      try {
        const state = await (await fetch(`${other.base}/api/state?me=viewer`)).json();
        expect(state.record).toEqual([]);
        expect(state.belt).toMatchObject({ name: "The house skeleton", score: 0, version: 0 });
        expect(state.hall).toEqual([]);
      } finally {
        await other.close();
      }
    }
  });
});
