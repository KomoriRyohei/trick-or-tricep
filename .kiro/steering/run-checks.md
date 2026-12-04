---
inclusion: manual
---
# Verify (/run-checks)

Check whether this repository keeps its promises, in the order below, and report the results briefly. If a step fails, stop there and investigate the cause. Do not skip or weaken tests.

1. `corepack pnpm -r test`: the kit's invariants (INV-1 to INV-8), the properties of Trick or Tricep (the round, the line-up, the judge, the costumes, the places), and the two hosts (`apps/edge`, `apps/host`)
2. `PBT_RUNS=2000 corepack pnpm -r test`: the same tests, 2,000 runs per property
3. `./scripts/guard-privacy.sh`: app code does not keep or send images or sound
4. `corepack pnpm -r typecheck` (the kit, Trick or Tricep, the hosts and the edge)
5. Read each Correctness Property in `.kiro/specs/*/design.md` one by one, and check that a test for the matching property actually exists (for the kit, `packages/kit/src/contract/index.ts`; for Trick or Tricep, `apps/bone-classic/test/*.test.ts`; for the hosts, `apps/edge/test/router.test.ts` and `apps/host/test/host.test.ts`)

Not part of this list, because they need a browser, a network or a Cloudflare account: `apps/bone-classic/e2e/hall.mjs` (against `node server.ts` or `wrangler dev`) and `apps/edge/smoke.mjs`.

Report in this order: the number passed, the number failed, the counterexample (the smallest one, if any), and where the code differed from the spec.
