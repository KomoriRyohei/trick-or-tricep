---
inclusion: manual
---
# Verify (/run-checks)

Check whether this repository keeps its promises, in the order below, and report the results briefly. If a step fails, stop there and investigate the cause. Do not skip or weaken tests.

1. `corepack pnpm -r test`: the kit's invariants (INV-1 to INV-8), Bone Classic's invariants (B1 to B6), Deploy Baton, the hosts, and the archived ghost's rules
2. `PBT_RUNS=2000 corepack pnpm -r test`: the same tests, 2,000 runs per property
3. `./scripts/guard-privacy.sh`: app code does not keep or send images or sound
4. `corepack pnpm -r typecheck` (the kit, Bone Classic, Deploy Baton, the hosts, the edge, the archived ghost)
5. Read each Correctness Property in `.kiro/specs/*/design.md` one by one, and check that a test for the matching property actually exists (for the kit, `packages/kit/src/contract/index.ts`; for Bone Classic, `apps/bone-classic/test/*.test.ts` and `apps/edge/test/router.test.ts`; for the archived ghost, `archive/noppera/test/*.pbt.test.ts` and `archive/noppera/test/copy.test.ts`; Deploy Baton is `apps/deploy-baton/test/*.pbt.test.ts`)

Not part of this list, because they need a browser, a network or your Cloudflare account: `apps/bone-classic/e2e/hall.mjs` (against `node server.ts` or `wrangler dev`) and `apps/edge/smoke.mjs`.

Report in this order: the number passed, the number failed, the counterexample (the smallest one, if any), and where the code differed from the spec.
