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

## Know who is calling (caller tokens)

A handover is only as good as the name behind it. The kit stores whatever participant id you give it, so a server that takes the id from a request body trusts anyone who can type. `createCallerAuth` signs and verifies small tokens, with no storage and no dependency except `node:crypto` (Node, and Cloudflare Workers with `nodejs_compat`).

```ts
import { createCallerAuth, mayTouch, parseSecretList, participantOf, scopedTokenId } from "@one-baton/kit";

const auth = createCallerAuth({ secrets: parseSecretList(process.env.BATON_AUTH_SECRETS), now: Date.now });
const token = auth.issue({ team: "acme", name: "ana", kind: "person", expiresAt: Date.now() + 30 * 86_400_000, scope: ["deploy:"] });
const v = auth.verify(token);                                     // { ok: true, caller: { team, name, kind, scope, expiresAt } } or { ok: false, reason }
if (!v.ok) return reject(401, v.reason);                          // malformed | unsupported-version | bad-signature | expired
if (!mayTouch(v.caller, "deploy:web")) return reject(403);        // scope: token-id prefixes this caller may touch
const id = scopedTokenId(v.caller.team, "deploy:web");            // "acme/deploy:web": team A can never name team B's token
await kit.claim(id, { participant: participantOf(v.caller), idempotencyKey });   // participant "acme/ana"
```

| Call | What it does |
|---|---|
| `createCallerAuth({ secrets, now? })` | `secrets`: at least one, each at least 16 characters. The first signs, all verify. `now` is the clock for expiry |
| `issue({ team, name, kind, expiresAt?, scope? })` | A token `obk_v1.<claims>.<HMAC-SHA-256>`. `kind` is `"person"`, `"ci"` or `"agent"`. Throws `TypeError` for invalid claims |
| `verify(token)` | Never throws. Constant-time MAC comparison against every secret. Expired at and after `expiresAt` |
| `inspectToken(token)` | Reads the claims with no secret and **no check**. For showing a token to its owner, never for deciding anything |
| `participantOf(caller)`, `scopedTokenId(team, id)`, `splitScopedTokenId(id)` | `team/name` and `team/id`. A team has no `/`, so a token of team A never yields an id of team B (a tested invariant) |
| `mayTouch(caller, tokenId)` | The scope check. The kit does not enforce it for you: you call it where you handle the request |
| `parseSecretList(text)` | `"new,old"` to `["new","old"]` |

Limits, plainly:

- **Bearer tokens.** Whoever has the string is the caller. Keep tokens in a secret store or an environment variable, never in code, logs or URLs. The `obk_` prefix is there so that a leaked one can be found with a search.
- **Secrets** belong in a secret store (a Worker secret, a CI secret), not in the repository. A secret of at least 16 characters is required; use 32 random bytes.
- **Rotate by adding a secret.** Put the new secret first (`"new,old"`): new tokens are signed with it, old tokens still verify. When the old tokens have expired or been replaced, remove the old secret.
- **No revocation.** Verification is stateless, so there is no list of tokens to strike one from. A token is valid until it expires or its secret is removed. Give tokens an expiry.
- **No accounts.** The kit proves that a token was made by someone with a secret. It does not know people, passwords, groups or single sign-on.

## Your own store

A store is eight methods (`src/store/types.ts`). The only hard one is `commit`: every condition in the plan holds and everything is written, or nothing is.

`memoryStore()` is for tests and single-process servers. `doStore(ctx.storage)` is the store for a SQLite-backed Cloudflare Durable Object (one object per token): one `transactionSync` per commit, no dependency; it passes the contract below over an in-memory fake of the storage, and runs on the public demo. `dynamoStore({ client, table })` (`@one-baton/kit/dynamodb`) does one `TransactWriteItems` per commit; it is written but has not been run against DynamoDB yet.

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
