---
inclusion: always
---
# Invariants (exactly-one / exactly-once)

These are the most important promises in this repository. No change to any file may break them.
For details, see INV-1 to INV-8 in `.kiro/specs/one-baton-kit/requirements.md`.

1. **There is always exactly one holder.** Never write code that sets `holder` to null or creates a second holder. When nobody comes to receive the token, the holder stays the participant who released it (`released`)
2. **A handover is one conditional write.** Changing the holder, appending the hop, removing the participant from the queue, and recording the idempotency key all go into the same single commit. Never split them into two
3. **The condition is rev.** A commit is conditioned on `rev` still being the value that was read (`rev` goes up by 1 on every write; it is separate from `version`, which counts hops). Dropping the condition, doing `if (read) then write` in two steps, or holding a lock in the app are all forbidden
4. **A resend returns the same result.** The same `idempotencyKey` returns the first result. The hop is not added again
5. **Notify only after commit.** onArrive and any on-screen effect run only after the commit returns `ok`. The not-yet-notified mark is written in the same commit as the hop and cleared after the notice is delivered (at-least-once). The receiver deduplicates by `tokenId + version`
6. **The record is append-only.** Never rewrite or delete a hop. version runs from 0 with no gaps
7. **Expiry is not driven by a timer.** It is decided at the next claim (never create a moment when the holder is null)
8. **App writes go in the same commit.** App records that change together with a handover, such as try counts and points, go into the same commit through `appWrites`. Never write them in two steps, before or after

Procedure for changes:
- After changing `decide.ts`, `kit.ts`, or `store/*`, run the PBT (`corepack pnpm --filter @one-baton/kit test:pbt`) before moving on (the hook `kit-invariants-on-save` runs it on every save)
- When the PBT finds a counterexample, first keep its steps as-is in an example-based test, then fix the code
- To change an invariant itself, change requirements.md before the code, and confirm with a maintainer
