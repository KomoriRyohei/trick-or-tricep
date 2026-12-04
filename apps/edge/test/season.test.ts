import { describe, expect, it } from "vitest";
import { createArenaObject } from "../src/arena-object.ts";
import { API_JSON, jsonResponse, toApiRequest } from "../src/http.ts";
import { route, type ObjectNamespace, type RouterEnv } from "../src/router.ts";
import { fakeStorage } from "./support/fake-storage.ts";

const NOW = 1_700_000_000_000;

/** A Worker with a real arena object (over a fake storage) behind every object name the router asks for. */
function world() {
  const objects = new Map<string, ReturnType<typeof createArenaObject>>();
  const names: string[] = [];
  const arena: ObjectNamespace = {
    idFromName: (name) => name,
    get: ((name: string) => ({
      fetch: async (request: Request) => {
        names.push(name);
        let object = objects.get(name);
        if (!object) {
          object = createArenaObject({ storage: fakeStorage(), now: () => NOW });
          objects.set(name, object);
        }
        return jsonResponse(await object.fetch(toApiRequest(request)), API_JSON);
      },
    })) as never,
  };
  const baton: ObjectNamespace = { idFromName: (name) => name, get: (() => { throw new Error("no baton here"); }) as never };
  const env = (season?: string): RouterEnv => ({ ARENA: arena, BATON: baton, ...(season === undefined ? {} : { WORLD_SEASON: season }) });
  return { env, names, objects };
}

const send = (env: RouterEnv, path: string, body?: unknown) =>
  route(new Request(`https://example.test${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env);
const take = (env: RouterEnv, query: string, me: string) => send(env, `/api/take${query}`, { me, seat: `seat-${me}`, key: `key-${me}`, name: me });
const stateOf = async (env: RouterEnv, query = ""): Promise<{ record: { text: string }[]; mic: { state: string }; belt: { name: string; score: number } }> =>
  (await send(env, `/api/state?me=viewer${query}`)).json() as never;

describe("P59: the world arena's season in the Worker", () => {
  it("names the world's object `arena:world` by default and in season 1, and another object for another season", async () => {
    const { env, names } = world();
    await send(env(), "/api/state?me=a");
    await send(env("1"), "/api/state?me=a");
    await send(env("2"), "/api/state?me=a");
    await send(env("two-b"), "/api/state?me=a");
    await send(env("not valid!"), "/api/state?me=a");
    expect(names).toEqual(["arena:world", "arena:world", "arena:world:s2", "arena:world:stwo-b", "arena:world"]);
  });

  it("does not change a named arena's object, whatever the season", async () => {
    const { env, names } = world();
    for (const season of [undefined, "1", "2", "9", "nonsense!"]) await send(env(season), "/api/state?me=a&arena=e2e-abc");
    expect(new Set(names)).toEqual(new Set(["arena:e2e-abc"]));
  });

  it("starts a clean world when the season is raised: the belt, the hall and the record of the old season are not seen", async () => {
    const { env, objects } = world();
    await take(env("1"), "", "ann");
    const first = await stateOf(env("1"));
    expect(first.record.some((r) => /^claim: ann took the microphone/.test(r.text))).toBe(true);
    expect(first.mic.state).toBe("held");

    const second = await stateOf(env("2"));
    expect(second.record).toEqual([]);
    expect(second.mic.state).toBe("free");
    expect(second.belt).toMatchObject({ name: "The house skeleton", score: 0 });

    // the old season is still there, untouched, and simply not read any more by season 2
    expect((await stateOf(env("1"))).mic.state).toBe("held");
    expect([...objects.keys()].sort()).toEqual(["arena:world", "arena:world:s2"]);
  });

  it("keeps a named arena as it was across a season change", async () => {
    const { env } = world();
    await take(env("1"), "?arena=e2e-keep", "ann");
    const before = await stateOf(env("1"), "&arena=e2e-keep");
    const after = await stateOf(env("2"), "&arena=e2e-keep");
    expect(after).toEqual(before);
    expect(after.record.some((r) => /^claim:/.test(r.text))).toBe(true);
  });
});
