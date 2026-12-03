# Breaking it on purpose

A property test that never fails proves nothing. So each rule below was broken in the code, one at a time, the tests were run, and the code was restored. "Caught" means at least one property or example test failed.

47 breaks, 47 caught. Four were not caught at first; each led to a new test, listed at the end.

## The kit (`packages/kit`) — 22

| Break | Caught by |
|---|---|
| The store drops the condition on `rev` | INV-1 INV-6 (racing operations), INV-8 (simultaneous picks), INV-4 (conditions) |
| The store drops the "idempotency key not recorded yet" condition | INV-4 (conditions) |
| The store ignores app records that were only read | 13.5 (a pick whose rule read a record) |
| A deleted app record gets its `rev` back to 1 | 13.5 (deleted and written again) |
| `decide` leaves the new holder in the queue | INV-5 in four properties |
| `decide` ignores a stale `expectVersion` | INV-8 |
| `decide` ignores `notBefore` when passing | INV-1 INV-3 INV-5 (time limits) |
| `decide` ignores `notBefore` on a claim | the same |
| A delivery lease never runs out | the lease property |
| A hold limit never runs out | the hold-limit property |
| After the hold limit anyone can take it, not only the head of the queue | the hold-limit property |
| No arrival notice after a commit | the notice property |
| No arrival notice when a lost response is resent | the resend-notice example |
| Ids are not validated (`to: null` becomes the holder) | INV-1 (ids) |
| A duplicate request racing itself is not re-read | INV-2 (same request several times at once) |
| `sanitizePlace` always drops the place | INV-7 (a place with a country) |
| `sanitizePlace` does not round the latitude | INV-7 (any place) |
| The store drops an app write when the token changes hands | INV-8 (app writes commit with the pick) |
| `pick` does not validate ids | INV-1 (ids) |
| The request hash includes the place | INV-2 (a resend from another place) |
| A claim is accepted under `policy: "pick"` | the `WRONG_POLICY` examples |
| The idempotency record is not looked up | four properties |

## The Faceless Ghost (`apps/noppera`) — 12

| Break | Caught by |
|---|---|
| No limit of three tries | the model property, the three-tries property |
| A point for the holder on every miss, not only the third | the model property |
| The challenger who makes it on the third try also counts as turned away | the model property |
| The old face is kept after the ghost is taken (target and stand-in) | the ten-minute property |
| Only the old target is kept | "the previous holder's face is nowhere in storage" |
| The ten-minute deadline is ignored | the ten-minute property |
| The stand-in face never becomes the target | the ten-minute property |
| Sliders need the same score as the camera | "has to score ten more" |
| The try count is written separately from the try | the crash-and-resend property |
| A resend counts as a new try | the crash-and-resend property |
| A slider sets its two sides to different values | the slider properties |
| No notice when someone is turned away | the notice example |

## Deploy Baton (`apps/deploy-baton`) — 13

| Break | Caught by |
|---|---|
| The take that created the token is not recognized when resent | Property 2 |
| The kit's default of 5 retries instead of 64 | Property 1 (2 to 20 callers at once) |
| The hold limit is off by 1 ms | Property 4 |
| No delivery lease | Property 4 |
| A pass goes to the wrong name | Properties 3 and 5 |
| A random part in the derived key (a CI re-run would take twice) | Property 6 |
| The derived key ignores the caller's name | Property 6 |
| A resent old `received` is given the current fence instead of `lost` | Properties 2, 8 and 10 |
| `check` does not look at who is asking | Property 8 |
| `check` does not look at the number | Property 8 |
| The deploy guard accepts an older number | Property 9 |
| The deploy guard forgets the number it accepted | Property 9 |
| The derived key ignores the attempt of a CI re-run | Property 6 |

## Not caught at first

| Break | What was added |
|---|---|
| Kit: the store's idempotency condition | A direct test of every commit condition, one at a time |
| Kit: a duplicate request racing itself answered differently | Found by a new property, then fixed in the kit |
| Ghost: only the old target kept after a take | A check of what is actually stored, not what is shown |
| Deploy Baton: the key ignores the caller's name | Properties that change only the caller, only the token, or only the command |
