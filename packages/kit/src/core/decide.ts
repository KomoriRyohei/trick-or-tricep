import { km } from "./place.ts";
import type { AppItem, AppWrite, Command, Decision, Hop, KitConfig, Outcome, ParticipantId, Place, Status, TokenState, Waiter } from "./types.ts";

type Write<P> = NonNullable<Decision<P>["write"]>;

const fail = <P>(error: Extract<Outcome, { error: unknown }>["error"]): Decision<P> => ({ outcome: { error }, write: null });

/**
 * Decide what one command does. Pure: no clock, no storage, no randomness.
 * `now` and the config come in as arguments so that tests can drive time.
 * Returns the outcome and, if anything changes, the single write that makes it so.
 */
export function decide<P>(
  state: TokenState<P>,
  queue: readonly Waiter[],
  cmd: Command,
  now: number,
  cfg: KitConfig<P>,
  app: Readonly<Record<string, AppItem | null>> = {},
): Decision<P> {
  const write = (next: Partial<TokenState<P>>, extra: Partial<Pick<Write<P>, "appendHop" | "dequeue" | "enqueue" | "appWrites" | "appChecks">> = {}): Write<P> => ({
    expectRev: state.rev,
    next: { ...state, ...next, rev: state.rev + 1 },
    appendHop: null,
    dequeue: null,
    enqueue: null,
    appWrites: [],
    appChecks: [],
    ...extra,
  });

  /**
   * Nothing about the token changes, but the answer is still recorded under the idempotency key,
   * so a late resend gets this same answer instead of being decided again against a newer state.
   */
  const noWrite = (outcome: Outcome): Decision<P> => ({
    outcome,
    write: { expectRev: null, next: null, appendHop: null, dequeue: null, enqueue: null, appWrites: [], appChecks: [] },
  });

  /** The one place where the holder changes. Always exactly one hop, always one new holder. */
  const handover = (to: ParticipantId, toPlace: Place | null, status: Status, appWrites: AppWrite[] = []) => {
    // INV-1: the next holder is always a real participant. The kit validates input; this is the last line of defence.
    if (typeof to !== "string" || to === "") throw new TypeError("the next holder must be a participant id");
    const hop: Hop = {
      version: state.version + 1,
      from: state.holder,
      to,
      fromPlace: state.holderPlace,
      toPlace,
      at: now,
      km: km(state.holderPlace, toPlace),
    };
    const plan = write(
      {
        holder: to,
        holderPlace: toPlace,
        status,
        since: now,
        version: hop.version,
        deliveryDeadline: status === "delivered" && cfg.deliveryLease != null ? now + cfg.deliveryLease : null,
      },
      { appendHop: hop, dequeue: queue.find((w) => w.participant === to) ?? null, appWrites },
    );
    return { hop, plan };
  };

  const eligible = (w: Waiter) => w.notBefore === null || w.notBefore <= now;

  switch (cmd.kind) {
    case "claim": {
      if (cfg.policy === "pick") return fail("WRONG_POLICY");
      const p = cmd.participant;
      if (p === state.holder) {
        if (state.status !== "delivered") return noWrite({ result: "already-holding" });
        // The assigned holder has now seen it. No hop: the holder did not change.
        return {
          outcome: { result: "received", hop: null },
          // `since` restarts here: the hold limit counts from when the holder actually has it.
          write: write({ status: "held", since: now, deliveryDeadline: null, holderPlace: cmd.place ?? state.holderPlace }),
        };
      }
      const position = queue.findIndex((w) => w.participant === p);
      const takeIt = () => {
        const { hop, plan } = handover(p, cmd.place ?? queue[position]?.place ?? null, "held");
        return { outcome: { result: "received", hop } as Outcome, write: plan };
      };
      // Requirement 3.5 holds on every path: nobody receives the token before their own not-before time.
      const notBefore = position >= 0 ? queue[position]!.notBefore : (cmd.notBefore ?? null);
      const mayTake = notBefore === null || notBefore <= now;
      if (mayTake && state.status === "released") return takeIt();
      if (mayTake && state.status === "delivered" && state.deliveryDeadline !== null && now >= state.deliveryDeadline) return takeIt();
      if (state.status === "held" && cfg.maxHold != null && now - state.since >= cfg.maxHold) {
        // Expiry is judged here, on a claim, never by a timer: the holder is never null in between.
        if (queue.find(eligible)?.participant === p) return takeIt();
      }
      if (position >= 0) return noWrite({ result: "queued", position: position + 1 });
      const waiter: Waiter = { participant: p, place: cmd.place, enqueuedAt: now, notBefore: cmd.notBefore ?? null, seq: state.rev + 1 };
      return { outcome: { result: "queued", position: queue.length + 1 }, write: write({}, { enqueue: waiter }) };
    }

    case "pass": {
      if (cfg.policy === "pick") return fail("WRONG_POLICY");
      if (cmd.from !== state.holder) return fail("NOT_HOLDER");
      if (cmd.to !== undefined) {
        if (cmd.to === cmd.from) return fail("SELF_PASS");
        if (cfg.policy !== "directed") return fail("WRONG_POLICY");
        const known = queue.find((w) => w.participant === cmd.to);
        if (known && !eligible(known)) return fail("NOT_BEFORE");
        const { hop, plan } = handover(cmd.to, known?.place ?? null, "delivered");
        return { outcome: { result: "handed", hop }, write: plan };
      }
      const next = queue.find(eligible);
      if (next) {
        const { hop, plan } = handover(next.participant, next.place, "delivered");
        return { outcome: { result: "handed", hop }, write: plan };
      }
      // Nobody to hand to. The holder stays the holder and the token waits with them.
      if (state.status === "released") return noWrite({ result: "waiting" });
      return { outcome: { result: "waiting" }, write: write({ status: "released", deliveryDeadline: null }) };
    }

    case "pick": {
      if (cfg.policy !== "pick" || !cfg.rule) return fail("WRONG_POLICY");
      // The picker chose from a hand they saw at `expectVersion`. If it changed since, they must look again.
      if (cmd.expectVersion !== state.rev) return fail("CONTENDED");
      if (cmd.participant === state.holder) return fail("SELF_PASS");
      let picked;
      try {
        picked = cfg.rule.pick(state.payload, cmd.index, { participant: cmd.participant, now, app });
      } catch {
        return fail("RULE_REJECTED");
      }
      const appWrites = picked.appWrites ?? [];
      const written = new Set(appWrites.map((w) => w.key));
      if (written.size !== appWrites.length) return fail("RULE_REJECTED");
      // What the rule read but did not write is checked at commit too: the decision rests on it.
      const appChecks = Object.keys(app).filter((key) => !written.has(key)).map((key) => ({ key, expectRev: app[key]?.rev ?? null }));
      if (picked.handover) {
        const { hop, plan } = handover(cmd.participant, cmd.place, "held", appWrites);
        plan.next!.payload = picked.payload;
        plan.appChecks = appChecks;
        return { outcome: { result: "picked", handover: true, drawn: picked.drawn, hop }, write: plan };
      }
      return {
        outcome: { result: "picked", handover: false, drawn: picked.drawn, hop: null },
        write: write({ payload: picked.payload }, { appWrites, appChecks }),
      };
    }

    case "arrange": {
      if (cmd.from !== state.holder) return fail("NOT_HOLDER");
      const appWrites = cmd.appWrites ?? [];
      if (new Set(appWrites.map((w) => w.key)).size !== appWrites.length) return fail("INVALID_INPUT");
      return { outcome: { result: "arranged" }, write: write({ payload: cmd.payload as P }, { appWrites }) };
    }
  }
}
