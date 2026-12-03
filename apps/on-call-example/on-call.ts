/**
 * Who is on call. Exactly one person, handed to a named person, and taken over when a hand-over is not confirmed in time.
 * An example of the kit, not a sample app: it uses only the kit's public API (`@one-baton/kit`), and the kit is not changed for it.
 */
import { createBatonKit, memoryStore } from "@one-baton/kit";

const TOKEN = "on-call";
/** A hand-over that its receiver does not confirm within this time can be taken over by whoever claims next. */
export const CONFIRM_MS = 15 * 60_000;

export function createOnCall(now: () => number = Date.now) {
  const kit = createBatonKit({ store: memoryStore(), now, config: { policy: "directed", deliveryLease: CONFIRM_MS } });
  return {
    start: (who: string) => kit.createToken({ tokenId: TOKEN, firstHolder: who, payload: null }),
    /** The one on call names who is next. The key makes a resend change nothing. */
    handOver: (from: string, to: string, key: string) => kit.pass(TOKEN, { from, to, idempotencyKey: key }),
    /** The named person confirms (`received`), or anyone takes over after CONFIRM_MS. Before that, anyone else is `queued`. */
    takeOver: (who: string, key: string) => kit.claim(TOKEN, { participant: who, idempotencyKey: key }),
    /** The holder on record: always exactly one name. */
    whoIsOnCall: async (): Promise<string> => {
      const history = await kit.history(TOKEN);
      if (!history) throw new Error("nobody has started the rota");
      return history.hops[history.hops.length - 1]!.to;
    },
  };
}
