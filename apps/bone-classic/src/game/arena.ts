import { doStore } from "@one-baton/kit";
import { houseComment } from "../judge/house.ts";
import { judgeShout, type AiRequest, type JudgeBudget, type JudgeCache, type JudgePorts } from "../judge/judge.ts";
import type { Judgement } from "../judge/parse.ts";
import { clipShout } from "../judge/prompt.ts";
import { isEligible, whyNot, type EligibleInput } from "../shared/eligible.ts";
import { cleanName } from "../shared/names.ts";
import { hasWords } from "../shared/moderation.ts";
import { contestantAt, contestantFor } from "../shared/contestant.ts";
import { playerMonster } from "../shared/hall.ts";
import type { Kind } from "../shared/kinds.ts";
import { poseAt, setIndexAt } from "../shared/poses.ts";
import { MAX, totalOf, volumePoints } from "../shared/score.ts";
import { createBelt } from "./belt.ts";
import { createMic, HOLD_MS } from "./mic.ts";
import type { ArenaStorage } from "./storage.ts";

/**
 * One arena: one microphone, one belt, one hall, one record, one audience. It runs inside one Durable Object on the edge and
 * inside one object of memory on Node. Everything with a decision in it takes `now` from outside, and the judge comes in as a
 * port, so the tests drive time and put a fake judge in its place.
 *
 *   microphone  kit baton "mic"   (queue, 5 s hold, 8 s delivery lease)
 *   belt        kit baton "belt"  (pick; the rule is "strictly higher score")
 *   record      kv log:*          the last 30 operations as plain text (display only; no decision reads it)
 *   cache       kv jc:*           judgements of repeated shouts
 *   audience    memory            who is here, and cheers (shown, never scored)
 */
export interface Reply {
  status: number;
  body: unknown;
}

export interface ArenaOptions {
  storage: ArenaStorage;
  now: () => number;
  /** The `world` arena: no typed shouts, no judge preview. */
  world: boolean;
  /** The AI. Left out where there is none (Node): the house judge answers. */
  ai?: (request: AiRequest) => Promise<unknown>;
  /** AI calls per UTC day in this arena. Default 200 in the world, 20 elsewhere. */
  aiDailyCap?: number;
  /** The arena's id: its contestants are made from it and the clock (requirements 19.1). Default `world`, or `local` outside it. */
  arenaId?: string;
  /**
   * Who may be written to the belt (requirements 20.1). Default: `isEligible`. THE ONLY CALLERS THAT PASS ONE ARE TESTS of the belt
   * (they use short fake shouts). The hosts never do, and `test/world-closed.test.ts` reads their source to check it (20.13).
   */
  eligibility?: (input: EligibleInput) => boolean;
  /** The camera option of the tag team is offered (`TAG_CAMERA`, requirements 22.25). Default true; the hosts pass false when it is "off". */
  tagCamera?: boolean;
  /** Called when the model's answer was unusable twice and the house judge scored the shout. Default: one line on the console, with no shout text. */
  onInvalid?: (info: { tries: number }) => void;
}

export interface TakeBody {
  me: string;
  seat: string;
  key: string;
  name?: string;
}

export interface ShoutBody {
  me: string;
  seat: string;
  key: string;
  fence: number;
  text: string;
  loud: number;
  name?: string;
  typed?: boolean;
  /**
   * The tag team (requirements 22.9): the kind the player chose, the set, and the pose just called. The server makes the player's
   * monster from these and the participant id (`hallOf`), and the judge is told it; the fit is judged against the called pose.
   */
  tag?: { kind: Kind; set: number; pose: string };
  /** The athlete's pose score, 0 to 100. Taken and not kept: it decides nothing the server stores (requirements 22.15). */
  pose?: number;
  /** The pose came from `?pose=auto` (a test arena only): the record says "simulated pose (test)". */
  simpose?: boolean;
}

export const LOG_KEEP = 30;
export const CACHE_MAX = 300;
const HERE_MS = 30_000;
const CHEER_WINDOW_MS = 10_000;
const MAX_STAND = 24;
const NO_WORDS = "No words came out. The skeleton heard only rattling.";

const DAY_MS = 86_400_000;
const utcDay = (t: number): string => new Date(t).toISOString().slice(0, 10);

interface Hold {
  fence: number;
  seat: string;
  me: string;
  name: string;
  pose: string;
  at: number;
}

export function createArena(options: ArenaOptions) {
  const { storage, now, world } = options;
  const { kv } = storage;
  const store = doStore(storage);
  const mic = createMic({ store, now });
  const belt = createBelt({ store, now });
  const dayCap = options.aiDailyCap ?? (world ? 200 : 20);
  const arenaId = options.arenaId ?? (world ? "world" : "local");
  const eligible = options.eligibility ?? isEligible;
  /** One line, no shout text, when the model's answer was unusable and the house judge scored instead (to see how often it happens). */
  const logInvalid = options.onInvalid ?? ((info: { tries: number }): void => console.log(JSON.stringify({ event: "judge-answer-invalid", arena: arenaId, tries: info.tries, fallback: "house" })));
  /** Attempts that were not entered, by participant, newest last. Memory only (like the audience): never stored, never shown to anyone else, never with words. */
  const notEntered = new Map<string, { at: number; fence: number }[]>();
  const NOT_ENTERED_KEEP = 5;

  // ---- the record -------------------------------------------------------------------------------------------------
  async function log(text: string): Promise<void> {
    const seq = (kv.get<number>("meta:seq") ?? 0) + 1;
    kv.put("meta:seq", seq);
    kv.put(`log:${String(seq).padStart(10, "0")}`, { seq, at: now(), text });
    kv.delete(`log:${String(seq - LOG_KEEP).padStart(10, "0")}`);
  }
  function readLog(): { seq: number; at: number; text: string }[] {
    return [...kv.list<{ seq: number; at: number; text: string }>({ prefix: "log:" })].map(([, v]) => v).reverse();
  }

  // ---- the AI's budget (the free allocation) and the cache --------------------------------------------------------
  const budget: JudgeBudget = {
    allow() {
      const t = now();
      if (t < (kv.get<number>("ai:pause") ?? 0)) return false;
      const day = kv.get<{ date: string; n: number }>("ai:day");
      return !(day && day.date === utcDay(t) && day.n >= dayCap);
    },
    spent() {
      const t = now();
      const day = kv.get<{ date: string; n: number }>("ai:day");
      kv.put("ai:day", { date: utcDay(t), n: day && day.date === utcDay(t) ? day.n + 1 : 1 });
    },
    failed(error) {
      const fails = (kv.get<number>("ai:fails") ?? 0) + 1;
      kv.put("ai:fails", fails);
      const message = error instanceof Error ? error.message : String(error);
      const t = now();
      // The text of the "allocation used up" error is not documented where this was written: any error pauses a little,
      // and one that mentions the allocation pauses until the next 00:00 UTC.
      if (/neuron|quota|allocation|limit|upgrade|capacity/i.test(message)) kv.put("ai:pause", (Math.floor(t / DAY_MS) + 1) * DAY_MS);
      else if (fails >= 2) kv.put("ai:pause", t + 60_000);
    },
    worked() {
      kv.delete("ai:fails");
    },
  };
  const cache: JudgeCache = {
    get: (key) => kv.get<Judgement>(`jc:${key}`),
    put(key, value) {
      const n = kv.get<number>("meta:jcn") ?? 0;
      if (kv.get(`jc:${key}`) === undefined) {
        if (n >= CACHE_MAX) return;
        kv.put("meta:jcn", n + 1);
      }
      kv.put(`jc:${key}`, value);
    },
  };
  const aiWorks = (): boolean => options.ai !== undefined && budget.allow();

  // ---- the audience (memory only) ---------------------------------------------------------------------------------
  const here = new Map<string, number>();
  const lastCheer = new Map<string, number>();
  let cheerTotal = 0;
  let cheerTimes: number[] = [];
  function touch(me: string): void {
    const t = now();
    here.set(me, t);
    if (here.size > 500) for (const [id, at] of here) if (t - at > 60_000) here.delete(id);
  }
  function audience() {
    const t = now();
    const count = [...here.values()].filter((at) => t - at <= HERE_MS).length;
    cheerTimes = cheerTimes.filter((at) => t - at <= CHEER_WINDOW_MS);
    return { here: count, shown: Math.min(MAX_STAND, count), cheers: cheerTotal, recent: cheerTimes.length };
  }

  // ---- the alarm --------------------------------------------------------------------------------------------------
  async function syncAlarm(): Promise<void> {
    const want = await mic.alarmAt();
    const have = await storage.getAlarm();
    if (want === null) {
      if (have !== null) await storage.deleteAlarm();
    } else if (have !== want) {
      await storage.setAlarm(want);
    }
  }

  let isReady = false;
  async function ready(): Promise<void> {
    if (isReady) return;
    await mic.ensure();
    await belt.ensure();
    isReady = true;
  }

  const holdOf = (): Hold | undefined => kv.get<Hold>("mic:hold");

  /** The hold or the delivery lease has run out: the microphone moves on. Called by the alarm and by every request. */
  async function expireIfDue(): Promise<void> {
    const v = await mic.view();
    if (!(v.expired || (v.state === "delivered" && v.leftMs === 0))) return;
    const hold = holdOf();
    const who = hold && hold.seat === v.holder ? hold.name : "the one who was next";
    const done = await mic.expire();
    if ("error" in done || done.result === "none") return;
    await log(v.state === "held" ? `expire: the hold of ${who} ran out (fence ${v.fence})` : `expire: ${who} did not take the microphone in time (fence ${v.fence})`);
    await log(done.result === "handed" ? `pass: the microphone went to the next in line (fence ${done.fence})` : `pass: the microphone is free, nobody is waiting (fence ${v.fence})`);
    await syncAlarm();
  }

  // ---- state ------------------------------------------------------------------------------------------------------
  async function state(q: { me: string; seat: string | null }): Promise<Reply> {
    await ready();
    await expireIfDue();
    touch(q.me);
    const t = now();
    const p = poseAt(t);
    const who = contestantAt(arenaId, t);
    const m = await mic.view();
    const hold = holdOf();
    const mineSeat = q.seat !== null && m.holder === q.seat;
    const position = q.seat === null ? null : await mic.position(q.seat);
    const b = await belt.view();
    const holderName = m.state === "held" ? (hold && hold.seat === m.holder ? hold.name : "Someone") : null;
    return {
      status: 200,
      body: {
        now: t,
        pose: { index: p.index, id: p.pose.id, name: p.pose.name, msLeft: p.msLeft },
        contestant: { set: who.set, kind: who.kind, number: who.number, name: who.name, quirks: who.quirks },
        mic: {
          state: m.state,
          holder: holderName,
          holderIsMe: mineSeat && m.state === "held",
          myTurn: mineSeat && m.state === "delivered",
          fence: m.fence,
          leftMs: m.leftMs,
          waiting: m.queue.length,
          position,
        },
        belt: { score: b.score, name: b.name, shout: b.shout, at: b.at, version: b.version, mine: b.owner !== null && b.owner === q.me },
        hall: await belt.hall(20),
        audience: audience(),
        record: readLog(),
        // only for the participant who asks: the attempts of theirs that were not entered (requirements 20.5)
        notEntered: (notEntered.get(q.me) ?? []).map((n) => ({ at: n.at, fence: n.fence, text: "not entered: not a call" })),
        judge: aiWorks() ? "ai" : "house",
        tag: { camera: options.tagCamera !== false },
      },
    };
  }

  // ---- take -------------------------------------------------------------------------------------------------------
  async function take(b: TakeBody): Promise<Reply> {
    await ready();
    await expireIfDue();
    touch(b.me);
    const name = cleanName(b.name, b.me);
    const seen = await mic.seen(b.key);
    const before = await mic.position(b.seat);
    const ans = await mic.take(b.seat, b.key);
    if ("error" in ans) return { status: ans.error === "key-reused" ? 409 : ans.error === "busy" ? 503 : 400, body: ans };
    if (ans.result === "received" && !seen) {
      kv.put("mic:hold", { fence: ans.fence, seat: b.seat, me: b.me, name, pose: poseAt(now()).pose.id, at: now() } satisfies Hold);
      await log(`claim: ${name} took the microphone (fence ${ans.fence})`);
    } else if (ans.result === "queued" && !seen && before === null) {
      await log(`claim: ${name} is waiting, place ${ans.position} (the microphone is at fence ${(await mic.view()).fence})`);
    }
    await syncAlarm();
    return { status: 200, body: ans };
  }

  // ---- shout ------------------------------------------------------------------------------------------------------
  const inflight = new Map<string, Promise<Reply>>();

  /** One shout. A second request with the same key while the first is being judged waits for the first's answer. */
  function shout(b: ShoutBody): Promise<Reply> {
    const running = inflight.get(b.key);
    if (running) return running;
    const p = shoutOnce(b).finally(() => inflight.delete(b.key));
    inflight.set(b.key, p);
    return p;
  }

  async function shoutOnce(b: ShoutBody): Promise<Reply> {
    if (b.typed === true && world) return { status: 403, body: { error: "typed-not-allowed" } };
    if (b.simpose === true && world) return { status: 403, body: { error: "simulated-pose-not-allowed" } };
    await ready();
    await expireIfDue();
    touch(b.me);

    // A resend gets the first answer: nothing is judged again and nothing is counted again.
    const first = await belt.seen(b.key);
    if (first) return { status: 200, body: first };

    // The hold is checked at the moment the shout arrives. Late or stale: never judged, never at the belt.
    const hold = await mic.check(b.seat, b.fence);
    if (!hold.current) {
      await log(`refused: the microphone had moved on (fence ${b.fence} is stale)`);
      return { status: 409, body: { refused: true, reason: "stale", fence: b.fence, currentFence: hold.fence, message: "The microphone had moved on." } };
    }

    const held = holdOf();
    // Tag team: the pose just called and the player's monster. Otherwise the pose and the contestant of the moment the hold began,
    // worked out here from the arena and the clock (never from the client).
    const poseId = b.tag ? b.tag.pose : held && held.fence === b.fence ? held.pose : poseAt(now()).pose.id;
    const who = b.tag ? playerMonster(arenaId, b.me, b.tag.kind, b.tag.set) : contestantAt(arenaId, held && held.fence === b.fence ? held.at : now());
    const name = cleanName(b.name, b.me);
    const empty = !hasWords(b.text);
    const judged = await judgeShout(b.text, poseId, { ...(options.ai ? { ai: options.ai } : {}), cache, budget, invalid: logInvalid }, who);
    const moderated = !empty && judged.j.moderation === "blocked";
    const zero = empty || moderated;
    const parts = zero
      ? { bite: 0, form: 0, fit: 0, volume: 0 }
      : { bite: judged.j.bite, form: judged.j.form, fit: judged.j.fit, volume: volumePoints(b.loud) };
    const total = zero ? 0 : totalOf(parts);
    const comment = empty ? NO_WORDS : moderated ? "" : judged.j.comment;

    // Is it a call worth showing? Only the three judged parts count (never the volume), and the score above is not touched by it.
    const input: EligibleInput = { text: b.text, call: judged.j.call, bite: parts.bite, form: parts.form, fit: parts.fit };
    const entered = !zero && eligible(input);
    const why = zero || entered ? null : (whyNot(input) ?? "call");
    const result = { ok: true, total, parts, comment, judge: judged.source, moderated, shown: !moderated, empty, name, fence: b.fence, typed: b.typed === true, entered, ...(why === null ? {} : { notEntered: why }) };

    const beltAnswer = await belt.attempt({
      seat: b.seat,
      fence: b.fence,
      key: b.key,
      // the words go to the belt only when the shout is entered: an ineligible shout cannot become the belt's shout or a hall entry
      attempt: { total, name, shout: entered ? clipShout(b.text) : null, owner: b.me, result, eligible: entered },
    });
    if ("error" in beltAnswer) return { status: beltAnswer.error === "busy" ? 503 : beltAnswer.error === "key-reused" ? 409 : 400, body: beltAnswer };

    const tag = (b.typed === true ? " [typed (test)]" : "") + (b.simpose === true ? " [simulated pose (test)]" : "");
    if (why !== null) {
      // not entered: nothing in the public record. Only the shouter's own page is told, from memory, and never the words (20.4, 20.5)
      const mine = [...(notEntered.get(b.me) ?? []), { at: now(), fence: b.fence }].slice(-NOT_ENTERED_KEEP);
      if (notEntered.size >= 500 && !notEntered.has(b.me)) notEntered.clear();
      notEntered.set(b.me, mine);
    } else {
      await log(
        moderated
          ? `attempt: a shout that is not shown scored 0 (fence ${b.fence})${tag}`
          : empty
            ? `attempt: no words came out, 0 (fence ${b.fence})${tag}`
            : `attempt: ${name} scored ${total} (bite ${parts.bite}, form ${parts.form}, fit ${parts.fit}, volume ${parts.volume}), judged by the ${judged.source === "ai" ? "AI judge" : "house judge"} (fence ${b.fence})${tag}`,
      );
    }
    if (beltAnswer.handover) await log(`belt: ${name} took the belt with ${total} (it was ${String(beltAnswer.drawn.previous)}), belt fence ${beltAnswer.fence}`);

    const released = await mic.release(b.seat, `rel:${b.key}`);
    if ("result" in released) {
      await log(released.result === "handed" ? `pass: the microphone went to the next in line (fence ${released.fence})` : `pass: the microphone is free, nobody is waiting (fence ${b.fence})`);
    }
    await syncAlarm();
    return { status: 200, body: beltAnswer.drawn };
  }

  // ---- the rest ---------------------------------------------------------------------------------------------------
  async function cheer(me: string): Promise<Reply> {
    touch(me);
    const t = now();
    if (t - (lastCheer.get(me) ?? -Infinity) >= 1000) {
      lastCheer.set(me, t);
      cheerTotal += 1;
      cheerTimes.push(t);
      if (lastCheer.size > 500) lastCheer.clear();
    }
    return { status: 200, body: audience() };
  }

  /** Judge a text against a pose and change nothing in the game. Not in the world. It skips the cache (so two runs are two judgements) and counts against the AI budget. */
  async function preview(b: { text: string; pose?: string; set?: number; of?: string }): Promise<Reply> {
    if (world) return { status: 404, body: { error: "not found" } };
    const poseId = b.pose ?? poseAt(now()).pose.id;
    // `of` and `set` fix the contestant (the eval uses them); otherwise it is the one on stage now
    const who = contestantFor(b.of ?? arenaId, b.set ?? setIndexAt(now()));
    const ports: JudgePorts = { ...(options.ai ? { ai: options.ai } : {}), budget, invalid: logInvalid };
    const judged = await judgeShout(b.text, poseId, ports, who);
    const moderated = hasWords(b.text) && judged.j.moderation === "blocked";
    const j = judged.j;
    return {
      status: 200,
      body: {
        judge: judged.source,
        moderated,
        parts: moderated ? { bite: 0, form: 0, fit: 0 } : { bite: j.bite, form: j.form, fit: j.fit },
        comment: moderated ? "" : j.comment === "" ? houseComment(j.bite) : j.comment,
        contestant: { set: who.set, number: who.number, name: who.name, quirks: who.quirks },
        // does it make sense as a call (the judge's answer), and would the belt take it (requirements 20.1); the score is the same either way
        call: !moderated && j.call === true,
        eligible: !moderated && isEligible({ text: b.text, call: j.call, bite: j.bite, form: j.form, fit: j.fit }),
        max: { bite: MAX.bite, form: MAX.form, fit: MAX.fit },
      },
    };
  }

  return {
    state,
    take,
    shout,
    cheer,
    preview,
    /** The alarm rang: the hold or the lease may have run out. */
    async alarm(): Promise<void> {
      await ready();
      await expireIfDue();
      await syncAlarm();
    },
    /** For the host: the hold limit, for tests and the page text. */
    holdMs: HOLD_MS,
  };
}

export type Arena = ReturnType<typeof createArena>;
