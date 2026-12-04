import { doStore } from "@one-baton/kit";
import { entrantFor, leaseDue, LEASE_MS, nameOf, PLACES, validPlace, type Entrant, type Occupant } from "../shared/contest.ts";
import type { AiRequest } from "../judge/judge.ts";
import type { Contestant } from "../shared/contestant.ts";
import { poseRateOk, type WirePose } from "../shared/posedata.ts";
import { isKind, type Kind } from "../shared/kinds.ts";
import { createPlaces } from "./places.ts";
import { createRounds, type Slot } from "./rounds.ts";
import type { ArenaStorage } from "./storage.ts";

/**
 * One contest (requirements 23): five places (kit batons), the audience, the lease, the record. It runs inside one Durable Object on
 * the edge (`contest:<id>`) and inside one object of memory on Node. Everything with a decision in it takes `now` from outside.
 *
 *   places     kit batons "place:0".."place:4"   (queue; the house fills a released place)
 *   occ:<i>    kv   who stands on place i (name, costume), shown only while its holder is still the baton's holder
 *   log:*      kv   the last 30 lines of the record (display only)
 *   audience   memory   who is here (never written to storage)
 *   beats      memory   the last heartbeat of each held place (the lease; 23.10)
 *
 * Every operation goes through one chain, so two claims in this object never run at the same time. The kit's conditional write is
 * still the guard: `test/places.pbt.test.ts` runs the kit without the chain.
 */
export interface Reply {
  status: number;
  body: unknown;
}

export interface ContestOptions {
  storage: ArenaStorage;
  now: () => number;
  id: string;
  /** The AI. Left out where there is none (Node): the house judge answers (23.29). */
  ai?: (request: AiRequest) => Promise<unknown>;
  /** AI judgements per UTC day in this contest. Default 60. */
  aiDailyCap?: number;
  /** The camera option is offered (`TAG_CAMERA`, 23.32). Default true; only `false` switches it off. */
  camera?: boolean;
}

export interface CheerInput {
  me: string;
  key: string;
  place: number;
  fence: number;
  text: string;
  loud: number;
  name?: string;
  typed?: boolean;
}

export interface JoinBody {
  me: string;
  role: "stage" | "seat";
  name?: string;
}
export interface StepBody {
  me: string;
  key: string;
  kind: string;
  place?: number;
  name?: string;
  simulated?: boolean;
}

export const LOG_KEEP = 30;
const HERE_MS = 30_000;
const MAX_SEATED = 24;

/** `watch`: someone who has only looked (a state request) and has not chosen a part. Never drawn in the seats. */
interface Presence {
  name: string;
  role: "stage" | "seat" | "watch";
  at: number;
  /** The favourite place of a seat (0 to 4), or null for none (25.7). Memory only; it is the place's number and nothing else. */
  fav: number | null;
  /** The seat number the hall gave this person (0 and up): fixed for as long as they are seated (25.6). Memory only. */
  seat: number | null;
}
interface Occ {
  holder: string;
  me: string;
  name: string;
  kind: Kind;
  simulated: boolean;
}

/** What a page may be told about a contestant (never more than the drawing and the judge need). */
const publicContestant = (c: Contestant) => ({ number: c.number, name: c.name, kind: c.kind, quirks: c.quirks, card: c.card, prop: c.prop, variant: c.variant, voice: c.voice, death: c.death });

export function createContest(options: ContestOptions) {
  const { storage, now, id } = options;
  const { kv } = storage;
  const places = createPlaces({ store: doStore(storage), now });

  const here = new Map<string, Presence>();
  const beats = new Map<number, { me: string; at: number }>();
  /** The latest pose of each held place, for the relay (23.31). Memory only; forgotten when the place is freed. */
  const poses = new Map<number, { w: WirePose; at: number }>();

  // ---- the chain: one operation at a time in this object -----------------------------------------------------------------
  let tail: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = tail.then(fn, fn);
    tail = run.then(() => undefined, () => undefined);
    return run;
  }

  let isReady = false;
  async function ready(): Promise<void> {
    if (isReady) return;
    await places.ensure();
    isReady = true;
  }

  // ---- the record -------------------------------------------------------------------------------------------------------
  function log(text: string): void {
    const seq = (kv.get<number>("meta:seq") ?? 0) + 1;
    kv.put("meta:seq", seq);
    kv.put(`log:${String(seq).padStart(10, "0")}`, { seq, at: now(), text });
    kv.delete(`log:${String(seq - LOG_KEEP).padStart(10, "0")}`);
  }
  const readLog = (): { seq: number; at: number; text: string }[] => [...kv.list<{ seq: number; at: number; text: string }>({ prefix: "log:" })].map(([, v]) => v).reverse();

  // ---- presence (memory only) -------------------------------------------------------------------------------------------
  function touch(me: string, patch: Partial<Presence> = {}): void {
    const t = now();
    const old = here.get(me);
    here.set(me, {
      name: patch.name ?? old?.name ?? nameOf(undefined, me),
      role: patch.role ?? old?.role ?? "watch",
      at: t,
      fav: patch.fav !== undefined ? patch.fav : (old?.fav ?? null),
      seat: old?.seat ?? null,
    });
    if (here.size > 500) for (const [k, p] of here) if (t - p.at > 60_000) here.delete(k);
  }

  // ---- looking at the places: leases end, the house fills --------------------------------------------------------------
  const occOf = (place: number): Occ | undefined => kv.get<Occ>(`occ:${place}`);

  /** Every request starts here: strays are settled, and a place with no heartbeat for the lease goes back to the house (23.9, 23.10). */
  async function look() {
    const t = now();
    const views = await places.views();
    const out = [];
    for (const v of views) {
      let view = v;
      if (view.status === "held") {
        const beat = beats.get(view.place);
        if (!beat || beat.me !== view.person) beats.set(view.place, { me: view.person ?? "", at: t });
        else if (leaseDue(true, beat.at, t)) {
          const occ = occOf(view.place);
          if (await places.release(view.place, "lease")) {
            log(`lease: ${occ && occ.holder === view.holder ? occ.name : "someone"} left place ${view.place + 1}, the house fills it (fence ${view.fence})`);
            beats.delete(view.place);
            poses.delete(view.place);
            view = await places.view(view.place);
          }
        }
      } else {
        beats.delete(view.place);
        poses.delete(view.place);
      }
      out.push(view);
    }
    return out;
  }

  const placeOf = (views: Awaited<ReturnType<typeof look>>, me: string): number | null => views.find((v) => v.person === me)?.place ?? null;

  function entrantAt(v: Awaited<ReturnType<typeof look>>[number]): Entrant {
    let occ: Occupant | null = null;
    if (v.person !== null) {
      const o = occOf(v.place);
      occ = o && o.holder === v.holder ? { me: o.me, name: o.name, kind: o.kind } : { me: v.person, name: nameOf(undefined, v.person), kind: "skeleton" };
    }
    return entrantFor(id, v.place, v.fence, occ);
  }

  const slotOf = (v: Awaited<ReturnType<typeof look>>[number]): Slot => {
    const e = entrantAt(v);
    return { place: v.place, fence: v.fence, house: e.house, name: e.name, person: v.person, contestant: e.contestant };
  };

  // the rounds and the cheers (23.19 to 23.30). `slots` goes through the chain, so a cheer reads the places like any other request;
  // the judge is then called OUTSIDE the chain, so a slow AI answer never holds up the polls.
  const rounds = createRounds({
    storage,
    now,
    id,
    ...(options.ai ? { ai: options.ai } : {}),
    ...(options.aiDailyCap === undefined ? {} : { aiDailyCap: options.aiDailyCap }),
    slots: () =>
      serial(async () => {
        await ready();
        return (await look()).map(slotOf);
      }),
    log,
  });

  // ---- state ------------------------------------------------------------------------------------------------------------
  function stateBody(me: string, views: Awaited<ReturnType<typeof look>>) {
    const t = now();
    const mine = placeOf(views, me);
    const seated = [...here.entries()].filter(([, p]) => p.role === "seat" && t - p.at <= HERE_MS);
    // Each person seated keeps a seat number for as long as they are seated: the lowest one nobody else holds (25.6). A person who
    // was away and found their seat taken is given a new one. Memory only; the page draws the seat from the number.
    for (const p of here.values()) if (p.seat !== null && !(p.role === "seat" && t - p.at <= HERE_MS)) p.seat = null;
    const held = new Set<number>();
    for (const [, p] of seated) {
      if (p.seat !== null && !held.has(p.seat)) held.add(p.seat);
      else p.seat = null;
    }
    for (const [, p] of seated) {
      if (p.seat !== null) continue;
      let s = 0;
      while (held.has(s)) s++;
      p.seat = s;
      held.add(s);
    }
    return {
      now: t,
      c: id,
      me: { place: mine, role: here.get(me)?.role ?? "watch" },
      places: views.map((v) => {
        const e = entrantAt(v);
        return { place: v.place, number: v.place + 1, fence: v.fence, house: e.house, name: e.name, kind: e.contestant.kind, mine: v.person === me, contestant: publicContestant(e.contestant), pose: v.person === null ? null : (poses.get(v.place)?.w ?? null) };
      }),
      // who is seated, in the order of joining: the name, the favourite place (or null) and the seat; never an id (25.6, 25.7)
      audience: seated.filter(([, p]) => (p.seat ?? 0) < MAX_SEATED).map(([, p]) => ({ name: p.name, fav: p.fav, seat: p.seat ?? 0 })),
      here: [...here.values()].filter((p) => t - p.at <= HERE_MS).length,
      record: readLog(),
      lease: LEASE_MS,
      judge: rounds.aiWorks() ? "ai" : "house",
      camera: options.camera !== false,
      ...rounds.view(views.map(slotOf)),
    };
  }

  /** `fav` is the seat's favourite place (a place's number only), `null` for none; left out, it is not changed (25.7). */
  function state(q: { me: string; fav?: number | null }): Promise<Reply> {
    return serial(async () => {
      await ready();
      touch(q.me, q.fav === undefined ? {} : { fav: q.fav === null || validPlace(q.fav) ? q.fav : null });
      return { status: 200, body: stateBody(q.me, await look()) };
    });
  }

  // ---- join (a presence, a name, a part) ----------------------------------------------------------------------------------
  function join(b: JoinBody): Promise<Reply> {
    return serial(async () => {
      await ready();
      const name = nameOf(b.name, b.me);
      const was = here.get(b.me);
      touch(b.me, { name, role: b.role });
      if (!was || was.role === "watch") log(`join: ${name} ${b.role === "seat" ? "took a seat" : "came to the stage door"}`);
      return { status: 200, body: { ok: true, name } };
    });
  }

  // ---- step on stage ----------------------------------------------------------------------------------------------------
  function step(b: StepBody): Promise<Reply> {
    return serial(async () => {
      await ready();
      if (!isKind(b.kind)) return { status: 400, body: { error: "bad request" } };
      const name = nameOf(b.name, b.me);
      touch(b.me, { name, role: "stage" });
      const views = await look();
      const had = placeOf(views, b.me);
      if (had !== null) return { status: 200, body: { result: "already", place: had, fence: views[had]!.fence } };

      const free = views.filter((v) => v.free).map((v) => v.place);
      if (free.length === 0) return { status: 200, body: { result: "full" } };
      const asked = b.place !== undefined && validPlace(b.place) ? b.place : null;
      // a place asked for that is not free is not taken: the person is told, and offered the next free one after it
      if (asked !== null && !free.includes(asked)) {
        const offered = free.find((p) => p > asked) ?? free[0]!;
        return { status: 200, body: { result: "taken", asked, offered } };
      }
      const order = asked !== null ? [asked] : free;
      for (const place of order) {
        const ans = await places.claim(place, b.me, b.key);
        if ("error" in ans) return { status: ans.error === "key-reused" ? 409 : ans.error === "busy" ? 503 : 400, body: ans };
        if (ans.result === "placed") {
          const holder = (await places.view(place)).holder;
          kv.put(`occ:${place}`, { holder, me: b.me, name, kind: b.kind, simulated: b.simulated === true } satisfies Occ);
          beats.set(place, { me: b.me, at: now() });
          log(`claim: ${name} stepped on stage as the ${b.kind} at place ${place + 1} (fence ${ans.fence})${b.simulated === true ? " [simulated pose (test)]" : ""}`);
          return { status: 200, body: { result: "placed", place, fence: ans.fence } };
        }
        // lost a race: the next free place is offered (23.6)
        const next = (await places.views()).filter((v) => v.free).map((v) => v.place);
        return { status: 200, body: { result: "taken", asked: place, offered: next.find((p) => p > place) ?? next[0] ?? null } };
      }
      return { status: 200, body: { result: "full" } };
    });
  }

  // ---- heartbeat ------------------------------------------------------------------------------------------------------
  function beat(b: { me: string; pose?: number; joints?: WirePose }): Promise<Reply> {
    return serial(async () => {
      await ready();
      touch(b.me);
      const t = now();
      const views = await places.views();
      const mine = placeOf(views, b.me);
      // the heartbeat renews the lease before anything is looked at, so a phone that came back just in time keeps its place
      if (mine !== null) {
        beats.set(mine, { me: b.me, at: t });
        // a pose score taken from the heartbeat (23.23): a number, clamped, kept only as a real score of this place at this fence
        if (b.pose !== undefined) rounds.pose(mine, views[mine]!.fence, b.pose);
        // the joint numbers for the relay: at most twice a second per place; a post that comes too soon is dropped, not an error (23.31)
        if (b.joints !== undefined && poseRateOk(poses.get(mine)?.at ?? null, t)) poses.set(mine, { w: b.joints, at: t });
      }
      // the answer is the state too: an athlete needs one request per cycle, not two (23.18)
      const after = await look();
      const place = placeOf(after, b.me);
      return { status: 200, body: { ...stateBody(b.me, after), held: place !== null } };
    });
  }

  // ---- leave --------------------------------------------------------------------------------------------------------
  function leave(b: { me: string }): Promise<Reply> {
    return serial(async () => {
      await ready();
      touch(b.me, { role: "watch" });
      const views = await places.views();
      const mine = placeOf(views, b.me);
      if (mine === null) return { status: 200, body: { left: false } };
      const occ = occOf(mine);
      const done = await places.release(mine, "leave");
      if (done) {
        beats.delete(mine);
        poses.delete(mine);
        log(`leave: ${occ && occ.holder === views[mine]!.holder ? occ.name : "someone"} left place ${mine + 1}, the house fills it`);
      }
      return { status: 200, body: { left: done } };
    });
  }

  // ---- start the round, cheer ---------------------------------------------------------------------------------------------
  function start(b: { me: string }): Promise<Reply> {
    return serial(async () => {
      await ready();
      const p = here.get(b.me);
      // anyone on stage or seated may start (23.19); someone who has only looked has not chosen a part
      if (!p || p.role === "watch") return { status: 403, body: { error: "join-first" } };
      touch(b.me);
      return rounds.start(p.name);
    });
  }

  function cheer(b: CheerInput): Promise<Reply> {
    const p = here.get(b.me);
    const name = nameOf(b.name ?? p?.name, b.me);
    touch(b.me, { name, role: p && p.role !== "watch" ? p.role : "seat" });
    return rounds.cheer({ me: b.me, key: b.key, place: b.place, fence: b.fence, text: b.text, loud: b.loud, name, typed: b.typed === true });
  }

  return {
    state,
    start,
    cheer,
    join,
    step,
    beat,
    leave,
    leaseMs: LEASE_MS,
    places: PLACES,
  };
}

export type Contest = ReturnType<typeof createContest>;
