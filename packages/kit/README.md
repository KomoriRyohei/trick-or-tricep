# @one-baton/kit

Hand **one unique thing** from holder to holder (people, CI jobs or AI agents). Always exactly one holder; each handover exactly once, under races, resends and crashes.

No runtime dependencies. TypeScript sources, run directly by Node 24 or bundled by anything that reads TypeScript.

## Add it to a project

The package is not on npm yet. Copy `packages/kit` into your workspace, or depend on it from the same pnpm workspace:

```json
{ "dependencies": { "@one-baton/kit": "workspace:*" } }
```

## Use it

```ts
import { createBatonKit, memoryStore } from "@one-baton/kit";

const kit = createBatonKit({
  store: memoryStore(),
  config: { policy: "directed", maxHold: 30 * 60_000, deliveryLease: 10 * 60_000 },
  onArrive: ({ to, version }) => notify(to, version),   // at-least-once; dedupe on tokenId + version
});

await kit.createToken({ tokenId: "deploy:web", firstHolder: "ana", payload: null });
await kit.pass("deploy:web", { from: "ana", to: "ben", idempotencyKey: crypto.randomUUID() });   // { result: "handed", hop }
await kit.claim("deploy:web", { participant: "ben", idempotencyKey: crypto.randomUUID() });      // ben confirms: { result: "received", hop: null }
```

| Call | What it does |
|---|---|
| `createToken({ tokenId, firstHolder, place?, payload })` | Creates the token with its first holder. If it exists, nothing changes |
| `claim(tokenId, { participant, idempotencyKey, place?, notBefore? })` | Take it if it is free, otherwise join the queue. The assigned holder confirms with it |
| `pass(tokenId, { from, to?, idempotencyKey })` | Hand it to `to` (`policy: "directed"`) or to the head of the queue. With nobody to take it, the holder keeps it, released |
| `pick(tokenId, { participant, index, expectVersion, idempotencyKey, appReads? })` | `policy: "pick"`: your rule decides whether the token changes hands, and what else is written with it |
| `arrange(tokenId, { from, payload, idempotencyKey, appWrites? })` | The holder replaces the payload |
| `peek(tokenId, participant?)` / `history(tokenId)` | Read. Nothing changes |

Every answer is a plain object: `{ result: … }` or `{ error: … }`. Nothing throws for a refused request.

**Resend freely.** Send the same request again with the same `idempotencyKey` and you get the first answer back. No second hop, no second place in the queue.

**Time limits are lazy.** `maxHold` and `deliveryLease` are judged on the next claim, never by a timer, so there is no moment without a holder.

### A rule of your own (`policy: "pick"`)

```ts
const kit = createBatonKit<{ cards: string[] }>({
  store,
  config: {
    policy: "pick",
    rule: {
      // Pure. Called inside the decision, again on every retry. Throw to refuse: nothing is written.
      pick(payload, index, ctx) {
        const card = payload.cards[index];
        if (card === undefined) throw new Error("no such card");
        const seen = ctx.app.draws ?? null;
        return {
          handover: card === "joker",                                   // true: exactly one new hop, to ctx.participant
          payload: { cards: payload.cards.filter((_, i) => i !== index) },
          drawn: card,
          appWrites: [{ key: "draws", expectRev: seen?.rev ?? null, value: ((seen?.value as number) ?? 0) + 1 }],
        };
      },
    },
  },
});
await kit.pick("deck", { participant: "ben", index: 2, expectVersion: (await kit.peek("deck"))!.rev, idempotencyKey: key, appReads: ["draws"] });
```

`appWrites` commit in the same transaction as the token, whether it changes hands or not. Records named in `appReads` are checked at commit: if one changed since it was read, the pick is decided again.

## Your own store

A store is eight methods (`src/store/types.ts`). The only hard one is `commit`: every condition in the plan holds and everything is written, or nothing is.

`memoryStore()` is for tests and single-process servers. `dynamoStore({ client, table })` (`@one-baton/kit/dynamodb`) does one `TransactWriteItems` per commit; it is written but has not been run against DynamoDB yet.

Check any store against the same promises the kit is tested with:

```ts
// my-store.pbt.test.ts (vitest)
import { runStoreContract } from "@one-baton/kit/contract";
import { myStore } from "./my-store.ts";

runStoreContract("my store", () => myStore());
```

(INV-7, the rounding of `place`, is optional in use: `place` is optional, and the kit never stores where a holder is more precisely than about 11 km, so it cannot become a tracker. An app that passes no `place` never meets it.)

That runs the property tests for INV-1 to INV-8: one holder, no lost or repeated handover, nothing left behind by a failed commit, and racing operations that end as if they had run one at a time. `faultyStore(inner, nextFault)` injects crashes before and after a commit.

## Tests

```sh
corepack pnpm --filter @one-baton/kit test             # 200 runs per property
PBT_RUNS=2000 corepack pnpm --filter @one-baton/kit test
```

The spec is in [`.kiro/specs/one-baton-kit`](../../.kiro/specs/one-baton-kit).
