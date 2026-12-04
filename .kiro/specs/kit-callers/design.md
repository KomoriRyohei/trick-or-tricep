# Design Document: Kit callers (caller auth and the Durable Object store)

## Overview

Two additions to `packages/kit`, as new files. Nothing in the existing kit changes (Requirement 9).

```
packages/kit/src/
  auth/
    caller.ts        types, validators, participantOf, scopedTokenId, splitScopedTokenId, mayTouch   (no import)
    token.ts         createCallerAuth, inspectToken, parseSecretList                                  (node:crypto only)
    index.ts         re-exports
  store/
    durable-object.ts   doStore, firstToken, TxStorage, SyncKv    (moved from apps/edge/src/store.ts)
  index.ts           + exports of the above         (edited: exports only)
packages/kit/test/
  props/caller-auth.pbt.test.ts          Properties C1 to C8
  props/durable-object-store.pbt.test.ts runStoreContract + the two store tests (moved from apps/edge/test)
  caller-auth.test.ts                    examples: the exact format, the reasons, parseSecretList, the stored limits
  support/fake-storage.ts                in-memory TxStorage
```

## Token format

```
obk_v1 . <claims: base64url of JSON> . <mac: 64 lowercase hex>
└────── signed text ──────────────┘
mac = HMAC-SHA-256(secret, "obk_v1." + claims)
```

- `obk_` makes a leaked token greppable. `v1` lets the format change; a verifier that does not know the version answers `unsupported-version`.
- The JSON is written in a fixed key order (`team`, `name`, `kind`, then `expiresAt`, then `scope` when present). It is only ASCII, because every field is checked against a pattern before it is written.
- The MAC covers the prefix, the version and the claims **as written**. So a re-encoding of the same claims (another base64 spelling of the last character) is a different string and fails: one changed character never verifies (Requirement 2.6).
- Hex, not base64url, for the MAC: `createHash(...).digest("hex")` is what the kit already uses on Workers, so the hex encoding is the safest to rely on. The token is 30 to 60 characters longer for it.

## Interfaces

```ts
type CallerKind = "person" | "ci" | "agent";
interface Caller { team: string; name: string; kind: CallerKind; scope?: string[]; expiresAt?: number }

type VerifyResult = { ok: true; caller: Caller } | { ok: false; reason: "malformed" | "unsupported-version" | "bad-signature" | "expired" };

createCallerAuth({ secrets: string[]; now?: () => number }): {
  issue(input: { team; name; kind; expiresAt?; scope? }): string;      // throws TypeError on invalid input
  verify(token: unknown): VerifyResult;                                // never throws
};
inspectToken(token: unknown): { ok: true; claims: Caller } | { ok: false; reason: "malformed" | "unsupported-version" };  // NOT authenticated
parseSecretList(text: string | null | undefined): string[];

participantOf({ team, name }): string;                 // "team/name"
scopedTokenId(team, tokenId): string;                  // "team/tokenId"
splitScopedTokenId(id): { team; tokenId } | null;
mayTouch({ scope? }, tokenId): boolean;
```

### Verify, in order

1. `token` is a string of at most 2048 characters matching `^obk_([A-Za-z0-9]+)\.([A-Za-z0-9_-]+)\.([0-9a-f]{64})$`, else `malformed`.
2. The version is `v1`, else `unsupported-version`.
3. For **every** secret compute the MAC of the signed text and compare with `timingSafeEqual` (both are 64 ASCII bytes, so the lengths are equal). Any match is a match; there is no early exit. None matches: `bad-signature`.
4. Only now decode and check the claims (patterns, no unknown key). A failure here cannot happen for a token this kit issued; it is `malformed`.
5. `expiresAt` present and `now() >= expiresAt`: `expired`.
6. `{ ok: true, caller }`.

### Why team isolation holds

`TEAM = ^[a-z0-9][a-z0-9_-]{0,31}$` has no `/`. `scopedTokenId(team, id) = team + "/" + id`, so the text before the first `/` is always exactly the team, whatever `id` contains. Two scoped ids are equal only if the teams are equal and the ids are equal. `participantOf` is built the same way (`name` has no `/` either). Both functions validate the team and throw rather than build a string that could be read as another team's.

What the kit does not do: it does not decide that a request for token id `x` should be turned into `scopedTokenId(team, x)`. The app does that, once, at its edge, with the team of a verified caller (as Deploy Baton, an earlier sample since removed, did). The kit gives it the function and the property that makes it safe.

## The Durable Object store

`durable-object.ts` is `apps/edge/src/store.ts` moved as it was (same keys `s: h: w: n: i: a:`, same percent-encoding, same single `transactionSync` per commit), with its storage interface (`SyncKv`, `TxStorage`) in the same file and the imports changed from `@one-baton/kit` to the kit's own relative paths. `apps/edge/src/storage.ts` keeps `AlarmStorage` and `ObjectStorage = TxStorage & AlarmStorage`, importing `TxStorage` from the kit. The objects of the two earlier samples (`baton-object.ts`, `ghost-object.ts`, since removed) imported `doStore` and `firstToken` from `@one-baton/kit`; today the contest's object reaches `doStore` through `createContest`. The test moves with it (Requirement 8.3); `apps/edge/test/support/fake-storage.ts` stays, because the contest object's test checks that an old alarm is cleared.

## Correctness Properties

Tests: `packages/kit/test/props/caller-auth.pbt.test.ts` (fast-check; runs per property from `PBT_RUNS`, default 200) and `packages/kit/test/props/durable-object-store.pbt.test.ts`.

### Property C1: Round trip

*For any* valid team, name, kind, optional scope and optional expiry in the future, and any secret list, a token issued with it verifies, under a clock before the expiry, to exactly those claims (and only those keys).

**Validates: Requirements 1.2, 2.1, 5.1**

### Property C2: One changed character never verifies

*For any* valid token, replacing any one character by a different character, deleting one character, or inserting one character gives a string for which `verify` is not `ok: true`.

**Validates: Requirements 2.2, 2.4, 2.6**

### Property C3: A secret that is not in the list fails

*For any* token issued under a secret S and any list of secrets that does not contain S, `verify` answers `bad-signature`.

**Validates: Requirements 2.4, 3.2**

### Property C4: Expiry is exact

*For any* expiry time T and token issued with `expiresAt: T`, `verify` is `ok` at any clock reading below T (including T − 1) and `expired` at T and at any later reading. A token without `expiresAt` verifies at every clock reading.

**Validates: Requirements 4.1, 4.2, 4.3**

### Property C5: Rotation

*For any* two different secrets, a token signed under the old one verifies under `[new, old]` and not under `[new]`; a token issued under `[new, old]` verifies under `[new]` and not under `[old]` (the first secret signs).

**Validates: Requirements 1.2, 3.1, 3.2**

### Property C6: Team isolation

*For any* two different teams A and B and any claims of each, and any token ids x and y (including ids that contain `/` and ids that look like another team's namespace): the participant id and the scoped token id made from a verified caller of A are not equal to any of B, `splitScopedTokenId(scopedTokenId(A, x))` is `{ team: A, tokenId: x }`, the scoped id of A does not start with `B/`, and verifying B's token never yields team A.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4**

### Property C7: Malformed input never throws

*For any* value at all (arbitrary strings, strings that start like a token, objects, numbers, `null`, tokens with parts cut or doubled), `verify` and `inspectToken` return a result and do not throw, and `verify` is `ok: false` unless the value is a token that this kit signed.

**Validates: Requirements 2.2, 2.3, 2.8**

### Property C8: Scope

*For any* caller with a scope and any token id, `mayTouch` is true exactly when the id starts with one of the prefixes. A caller with no scope may touch any id.

**Validates: Requirements 5.2**

### Property C9: The Durable Object store keeps INV-1 to INV-8

*For any* sequence of claims, passes and resends, any crash or lost response, and any interleaving, `doStore` over the fake storage passes the kit's contract (`runStoreContract`). A commit that fails at any one write leaves the storage as it was; tokens whose ids start alike do not see each other's rows.

**Validates: Requirements 8.2, 8.3** (and the kit's INV-1 to INV-8, through the contract)

### Examples (`test/caller-auth.test.ts`)

- the token starts with `obk_v1.` and has three parts; the claims decode to the issued JSON
- `issue` throws for each invalid field; `createCallerAuth` throws for no secret and for a 15-character secret
- `inspectToken` reads the claims of a token signed by a secret it does not have
- `parseSecretList("a, b,,c")` is `["a","b","c"]`; `undefined` is `[]`
- a token with a version other than `v1` is `unsupported-version`

## Testing and breaking it

Per steering, after writing the properties, break the code once on purpose and check that the matching test fails: compare the MAC against only the first secret (C5), drop the expiry check or use `>` (C4), build the scoped id without the team (C6), parse the claims before the MAC (C7's example and the order in the code), and let `mayTouch` ignore the scope (C8). The results are written in a comment at the top of the test file by a maintainer after running them: the agent in this session could not run any test.

## Not verified

- `createHmac`, `timingSafeEqual` and `btoa` on a real Worker. They are documented for `nodejs_compat`, and a maintainer's smoke check with auth on is the first real run.
