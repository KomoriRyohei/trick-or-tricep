import { createArena, type Arena, type Reply, type ShoutBody } from "../../src/game/arena.ts";
import type { AiRequest } from "../../src/judge/judge.ts";
import { memoryStorage } from "../../src/game/storage.ts";

/** A clock the test moves by hand. */
export function fakeClock(start = 1_700_000_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => void (t += ms), set: (v: number) => void (t = v) };
}

/** A total from 0 to 70 as three parts inside their caps (45, 15, 10). */
export function splitTotal(n: number): { bite: number; form: number; fit: number } {
  const total = Math.min(70, Math.max(0, Math.round(n)));
  const bite = Math.min(45, total);
  const form = Math.min(15, total - bite);
  const fit = Math.min(10, total - bite - form);
  return { bite, form, fit };
}

/**
 * A fake model. A shout of the form `s<number>` is scored with that total (volume is separate); the calls are counted.
 * `answer` can replace what the model says (any JSON, text, or a throw).
 */
export function fakeAi(answer?: (text: string, n: number) => unknown) {
  const calls: AiRequest[] = [];
  const run = async (request: AiRequest): Promise<unknown> => {
    calls.push(request);
    const user = request.messages[1]!.content;
    const text = /<shout>(.*)<\/shout>/s.exec(user)?.[1] ?? "";
    const n = Number(/^s(\d+)/.exec(text)?.[1] ?? 0);
    if (answer) return answer(text, n);
    return { response: { moderation: "ok", ...splitTotal(n), call: true, comment: `fake ${n}` } };
  };
  return { run, calls };
}

/**
 * An arena for a test. The tests of the belt, the mic and the judge use short fake shouts ("s41"), which are not calls, so by
 * default every shout is let through the eligibility rule (`eligibility: () => true`, the arena's test seam). Pass `strict: true`
 * for the real rule of shared/eligible.ts (requirements 20.1). The hosts never pass the seam (test/world-closed.test.ts).
 */
export function makeArena(options: { world?: boolean; ai?: (request: AiRequest) => Promise<unknown>; aiDailyCap?: number; clock?: ReturnType<typeof fakeClock>; arenaId?: string; strict?: boolean; onInvalid?: (info: { tries: number }) => void } = {}) {
  const clock = options.clock ?? fakeClock();
  const storage = memoryStorage();
  const arena = createArena({
    storage,
    now: clock.now,
    world: options.world ?? false,
    ...(options.ai ? { ai: options.ai } : {}),
    ...(options.aiDailyCap === undefined ? {} : { aiDailyCap: options.aiDailyCap }),
    ...(options.arenaId === undefined ? {} : { arenaId: options.arenaId }),
    ...(options.strict ? {} : { eligibility: () => true }),
    // the default writes a line to the console for every unusable answer; tests that do not look at it keep it quiet
    onInvalid: options.onInvalid ?? (() => {}),
  });
  return { arena, clock, storage };
}

let counter = 0;
export const uid = (prefix = "k"): string => `${prefix}${++counter}`;

export interface Got {
  status: number;
  body: Record<string, unknown>;
}
const as = (r: Reply): Got => ({ status: r.status, body: r.body as Record<string, unknown> });

/** Take the microphone as a new seat. */
export async function takeMic(arena: Arena, me: string, seat = uid("seat"), key = uid(), name = me): Promise<{ seat: string; got: Got }> {
  return { seat, got: as(await arena.take({ me, seat, key, name })) };
}

export async function shoutAs(arena: Arena, b: Partial<ShoutBody> & { seat: string; fence: number; text: string }): Promise<Got> {
  return as(await arena.shout({ me: "ann", key: uid(), loud: 0, ...b }));
}

export async function stateOf(arena: Arena, me = "viewer", seat: string | null = null): Promise<Record<string, any>> {
  return (await arena.state({ me, seat })).body as Record<string, any>;
}

/** Take the microphone and shout `text` at once. Returns the answer. */
export async function takeAndShout(arena: Arena, text: string, o: { me?: string; loud?: number; key?: string; name?: string } = {}): Promise<Got> {
  const me = o.me ?? "ann";
  const { seat, got } = await takeMic(arena, me, uid("seat"), uid(), o.name ?? me);
  if (got.body.result !== "received") throw new Error(`could not take the microphone: ${JSON.stringify(got.body)}`);
  return shoutAs(arena, { seat, fence: got.body.fence as number, text, me, loud: o.loud ?? 0, ...(o.key ? { key: o.key } : {}), ...(o.name ? { name: o.name } : {}) });
}
