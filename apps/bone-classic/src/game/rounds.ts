import { houseComment } from "../judge/house.ts";
import { judgeShout, type AiRequest, type JudgeBudget, type JudgeCache } from "../judge/judge.ts";
import type { Judgement } from "../judge/parse.ts";
import { clipShout } from "../judge/prompt.ts";
import { cooldownOk, COOLDOWN_MS, validPlace } from "../shared/contest.ts";
import type { Contestant } from "../shared/contestant.ts";
import { isEligible, whyNot, type EligibleInput } from "../shared/eligible.ts";
import { hasWords } from "../shared/moderation.ts";
import { callAt, CALL_MS, CALL_NAMES, cheerWindowOpen, HOLD_END, INTRO_MS, introAt, judgeMarks, placing, revealed, roundAt, roundPoses, ROUND_MS, stagedPose, type PlacingEntry } from "../shared/round.ts";
import { totalOf, volumePoints } from "../shared/score.ts";
import type { ArenaStorage } from "./storage.ts";

/**
 * The rounds and the cheers of a contest (requirements 23.19 to 23.30). Everything with a decision in it is in `shared/round.ts` and
 * `shared/contest.ts`; this file keeps the round, the pose scores and the shown cheers in storage, and the cool-down.
 *
 *   round:cur      the running (or last) round: its number and the server time it began
 *   ps:<n>:<p>:<c> a REAL pose score of place p in call c: { fence, score }. Nothing staged is ever written.
 *   ch:<n>:<seq>   a cheer that was SHOWN: { place, fence, call, total, name, text, at }. A hidden cheer is written nowhere.
 *   chk:<key>      the answer to the shouter of a shown cheer (a resend gets it again; the cheer is counted once)
 *   cool:<me>      the time of a seat's last cheer (the cool-down holds whatever the client sends)
 *   final:<n>      the placing of a finished round: the real numbers only; the staged ones are made again from the round and the fence
 */
export interface Slot {
  place: number;
  fence: number;
  house: boolean;
  name: string;
  /** The person who holds the place, or null for the house. */
  person: string | null;
  contestant: Contestant;
}

export interface Reply {
  status: number;
  body: unknown;
}

export interface RoundsOptions {
  storage: ArenaStorage;
  now: () => number;
  id: string;
  ai?: (request: AiRequest) => Promise<unknown>;
  /** AI judgements per UTC day in this contest (23.29). Default 60. */
  aiDailyCap?: number;
  slots: () => Promise<Slot[]>;
  log: (text: string) => void;
  onInvalid?: (info: { tries: number }) => void;
}

export interface CheerBody {
  me: string;
  key: string;
  place: number;
  fence: number;
  text: string;
  loud: number;
  name: string;
  typed: boolean;
}

interface Round {
  n: number;
  start: number;
}
interface PoseRow {
  fence: number;
  score: number;
}
interface CheerRow {
  place: number;
  fence: number;
  call: number;
  total: number;
  name: string;
  text: string;
  at: number;
  seq: number;
}
interface Final {
  entries: { place: number; fence: number; name: string; house: boolean; real: number; staged: boolean }[];
}

const DAY_MS = 86_400_000;
const utcDay = (t: number): string => new Date(t).toISOString().slice(0, 10);
const SHOWN_KEEP = 10;
const NO_WORDS = "No words came out. The judges heard only rattling.";
const pad = (n: number, w = 6): string => String(n).padStart(w, "0");

export function createRounds(o: RoundsOptions) {
  const { storage, now, id } = o;
  const { kv } = storage;
  const dayCap = o.aiDailyCap ?? 60;
  /** Answers to hidden cheers, memory only: a resend gets the same answer, and nothing hidden is stored (23.28). */
  const hidden = new Map<string, unknown>();
  const inflight = new Map<string, Promise<Reply>>();

  // ---- the AI's budget and the cache (the free allocation) ------------------------------------------------------------------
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
        if (n >= 300) return;
        kv.put("meta:jcn", n + 1);
      }
      kv.put(`jc:${key}`, value);
    },
  };
  const aiWorks = (): boolean => o.ai !== undefined && budget.allow();

  // ---- the round --------------------------------------------------------------------------------------------------------------
  const current = (): Round | undefined => kv.get<Round>("round:cur");

  /** Start a round when none is running (23.19). Anyone may; a second start while one runs answers the running round. */
  function start(name: string): Reply {
    const t = now();
    const cur = current();
    if (cur && roundAt(cur.start, t).running) return { status: 200, body: { started: false, round: { n: cur.n, start: cur.start } } };
    const n = (kv.get<number>("round:n") ?? 0) + 1;
    kv.put("round:n", n);
    // the number call comes first (25.14): the first pose starts INTRO_MS after the round is started, and until then no cheer is taken
    const first = t + INTRO_MS;
    kv.put("round:cur", { n, start: first } satisfies Round);
    // the rows of rounds before the last one are not needed any more
    for (const prefix of ["ps:", "ch:", "final:"]) for (const [key] of [...kv.list({ prefix })]) if (Number(key.split(":")[1]) < n - 1) kv.delete(key);
    o.log(`round: ${name} started round ${n}`);
    return { status: 200, body: { started: true, round: { n, start: first } } };
  }

  /** The athlete's pose score for the call now (23.23). Taken in the hold only; the best of the call is kept; clamped. */
  function pose(place: number, fence: number, raw: unknown): void {
    const cur = current();
    if (!cur || !validPlace(place) || typeof raw !== "number" || !Number.isFinite(raw)) return;
    const t = now();
    const call = callAt(cur.start, t);
    if (call === null || t - cur.start - call * CALL_MS >= HOLD_END) return;
    const score = Math.min(100, Math.max(0, Math.round(raw)));
    const key = `ps:${cur.n}:${place}:${call}`;
    const old = kv.get<PoseRow>(key);
    if (old && old.fence === fence && old.score >= score) return;
    kv.put(key, { fence, score } satisfies PoseRow);
  }

  const cheersOf = (n: number): CheerRow[] => [...kv.list<CheerRow>({ prefix: `ch:${n}:` })].map(([, v]) => v);
  const poseRow = (n: number, place: number, call: number): PoseRow | undefined => kv.get<PoseRow>(`ps:${n}:${place}:${call}`);

  // ---- a cheer ----------------------------------------------------------------------------------------------------------------
  function cheer(b: CheerBody): Promise<Reply> {
    const running = inflight.get(b.key);
    if (running) return running;
    const p = cheerOnce(b).finally(() => inflight.delete(b.key));
    inflight.set(b.key, p);
    return p;
  }

  async function cheerOnce(b: CheerBody): Promise<Reply> {
    const t = now();
    const cur = current();
    if (!cur || !cheerWindowOpen(cur.start, t)) return { status: 409, body: { refused: true, reason: "no-round", message: "No round is running." } };
    if (!validPlace(b.place)) return { status: 400, body: { error: "bad request" } };
    const slots = await o.slots();
    const slot = slots[b.place]!;
    // A cheer for a place whose entrant changed since it was aimed is refused, and the shouter is told (23.27).
    if (slot.fence !== b.fence) return { status: 409, body: { refused: true, reason: "stale", fence: b.fence, currentFence: slot.fence, message: "That place has a new entrant." } };

    // a resend gets the first answer: nothing is judged again and nothing is counted again
    const seen = kv.get<unknown>(`chk:${b.key}`) ?? hidden.get(b.key);
    if (seen !== undefined) return { status: 200, body: seen };

    // the cool-down is the server's (23.26): set before the judge is called, so a fast second request cannot overlap
    const last = kv.get<{ at: number }>(`cool:${b.me}`);
    if (!cooldownOk(last?.at ?? null, t)) return { status: 429, body: { refused: true, reason: "cooldown", waitMs: Math.max(0, COOLDOWN_MS - (t - (last?.at ?? 0))), message: "One cheer every six seconds." } };
    kv.put(`cool:${b.me}`, { at: t });

    const call = Math.min(2, callAt(cur.start, t) ?? 2);
    // the posedown is free posing: the judge is told the pose that asks the most of the whole body (the judge knows only the fixed list)
    const called = roundPoses(id, cur.n)[call]!;
    const poseId = called === "posedown" ? "most-muscular" : called;
    const empty = !hasWords(b.text);
    const judged = await judgeShout(b.text, poseId, { ...(o.ai ? { ai: o.ai } : {}), cache, budget, ...(o.onInvalid ? { invalid: o.onInvalid } : {}) }, slot.contestant);
    const moderated = !empty && judged.j.moderation === "blocked";
    const zero = empty || moderated;
    const parts = zero ? { bite: 0, form: 0, fit: 0, volume: 0 } : { bite: judged.j.bite, form: judged.j.form, fit: judged.j.fit, volume: volumePoints(b.loud) };
    const total = zero ? 0 : totalOf(parts);
    const input: EligibleInput = { text: b.text, call: judged.j.call, bite: parts.bite, form: parts.form, fit: parts.fit };
    const shown = !zero && isEligible(input);
    const why = zero || shown ? null : (whyNot(input) ?? "call");
    const comment = empty ? NO_WORDS : moderated ? "" : judged.j.comment === "" ? houseComment(judged.j.bite) : judged.j.comment;
    const common = { ok: true, place: b.place, fence: b.fence, call, judge: judged.source };

    if (!shown) {
      // Only the shouter is told, as "(not shown)"; nothing is stored or relayed (23.28). No words are echoed.
      const answer = { ...common, shown: false, total: 0, empty, moderated, ...(why === null ? {} : { notACall: true }), comment: "" };
      hidden.set(b.key, answer);
      if (hidden.size > 500) hidden.clear();
      return { status: 200, body: answer };
    }

    const seq = (kv.get<number>("meta:cheerSeq") ?? 0) + 1;
    kv.put("meta:cheerSeq", seq);
    const row: CheerRow = { place: b.place, fence: b.fence, call, total, name: b.name, text: clipShout(b.text), at: t, seq };
    kv.put(`ch:${cur.n}:${pad(seq)}`, row);
    const answer = { ...common, shown: true, total, parts, comment, name: b.name, typed: b.typed };
    kv.put(`chk:${b.key}`, answer);
    o.log(`cheer: ${b.name} cheered number ${b.place + 1}, ${total} (bite ${parts.bite}, form ${parts.form}, fit ${parts.fit}, volume ${parts.volume}), judged by the ${judged.source === "ai" ? "AI judge" : "house judge"} (fence ${b.fence})${b.typed ? " [typed (test)]" : ""}`);
    return { status: 200, body: answer };
  }

  // ---- what every phone is told ------------------------------------------------------------------------------------------------
  /** The real and the staged numbers of one place in one call. */
  function callNumbers(cur: Round, s: Slot, call: number, cheers: CheerRow[]) {
    const row = poseRow(cur.n, s.place, call);
    const poseReal = !s.house && row !== undefined && row.fence === s.fence;
    const pose = poseReal ? row!.score : stagedPose(id, cur.n, s.place, s.fence, call);
    const cheer = s.house ? 0 : cheers.filter((c) => c.place === s.place && c.fence === s.fence && c.call === call).reduce((sum, c) => sum + c.total, 0);
    return { pose, staged: !poseReal, cheer };
  }

  /** The placing of a finished round. The real numbers are frozen once (`final:<n>`); the staged ones are made again from the fence. */
  function finalOf(cur: Round, slots: Slot[]): PlacingEntry[] {
    let fin = kv.get<Final>(`final:${cur.n}`);
    if (!fin) {
      const cheers = cheersOf(cur.n);
      fin = {
        entries: slots.map((s) => {
          let real = 0;
          let anyStaged = false;
          for (let c = 0; c < 3; c++) {
            const nums = callNumbers(cur, s, c, cheers);
            if (!s.house) {
              real += nums.staged ? 0 : nums.pose;
              real += nums.cheer;
              anyStaged ||= nums.staged;
            }
          }
          return { place: s.place, fence: s.fence, name: s.name, house: s.house, real, staged: anyStaged };
        }),
      };
      kv.put(`final:${cur.n}`, fin);
    }
    return placing(
      fin.entries.map((e) => {
        let staged = 0;
        if (e.house) staged = [0, 1, 2].reduce((sum, c) => sum + stagedPose(id, cur.n, e.place, e.fence, c), 0);
        else if (e.staged) for (let c = 0; c < 3; c++) if (poseRow(cur.n, e.place, c)?.fence !== e.fence) staged += stagedPose(id, cur.n, e.place, e.fence, c);
        return { place: e.place, name: e.name, house: e.house, real: e.real, staged };
      }),
    );
  }

  function view(slots: Slot[]) {
    const t = now();
    const cur = current();
    if (!cur) return { round: null as null };
    const clock = roundAt(cur.start, t);
    const poses = roundPoses(id, cur.n).map((pid, i) => ({ id: pid, name: CALL_NAMES[i] ?? pid }));
    const intro = introAt(cur.start, t);
    const cheers = cheersOf(cur.n);
    const calls = [0, 1, 2]
      .filter((c) => revealed(c, cur.start, t))
      .map((c) => ({
        call: c,
        places: slots.map((s) => {
          const nums = callNumbers(cur, s, c, cheers);
          return { place: s.place, pose: nums.pose, poseStaged: nums.staged, cheer: nums.cheer, marks: judgeMarks(nums.pose, Math.min(100, nums.cheer)) };
        }),
      }));
    // the judges lean to the place with the most cheering in the call now (23.21)
    let lean: number | null = null;
    if (clock.running) {
      const sums = new Map<number, number>();
      for (const c of cheers) if (c.call === clock.call) sums.set(c.place, (sums.get(c.place) ?? 0) + c.total);
      const best = [...sums.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      lean = best ? best[0] : null;
    }
    // the words that fly up on the athletes' screens: the newest shown cheers; the number only once the scores are held up
    const flying = cheers.slice(-SHOWN_KEEP).map((c) => ({ seq: c.seq, name: c.name, text: c.text, place: c.place, call: c.call, at: c.at, ...(revealed(c.call, cur.start, t) ? { total: c.total } : {}) }));
    return {
      round: {
        n: cur.n,
        start: cur.start,
        running: clock.running,
        // the number call: no pose yet and no cheer (25.14); `step` is the half of the call that is on
        intro: intro !== null,
        introStep: intro === null ? null : intro.step,
        call: clock.call,
        phase: clock.phase,
        msInCall: clock.msInCall,
        leftMs: clock.leftMs,
        poses,
        pose: poses[clock.call],
        lean,
        calls,
        cheers: flying,
        ...(clock.running ? {} : { placing: finalOf(cur, slots) }),
        lengthMs: ROUND_MS,
      },
    };
  }

  return { start, cheer, pose, view, aiWorks, current };
}

export type Rounds = ReturnType<typeof createRounds>;
