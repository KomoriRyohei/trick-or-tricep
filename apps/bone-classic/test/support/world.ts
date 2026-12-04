import type { AiRequest } from "../../src/judge/judge.ts";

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
