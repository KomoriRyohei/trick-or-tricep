---
inclusion: manual
---
# Verify (/run-checks)

Check whether this repository keeps its promises, in the order below, and report the results briefly. If a step fails, stop there and investigate the cause. Do not skip or weaken tests.

1. `corepack pnpm -r test`: the kit's invariants (INV-1 to INV-8) and the tests of the ghost's rules
2. `PBT_RUNS=2000 corepack pnpm -r test`: the same tests, 2,000 runs per property
3. `./scripts/guard-privacy.sh`: app code does not keep or send video
4. `corepack pnpm --filter @one-baton/kit exec tsc --noEmit` and `corepack pnpm --filter @one-baton/noppera exec tsc --noEmit`, and `corepack pnpm --filter @one-baton/deploy-baton exec tsc --noEmit`
5. Read each Correctness Property in `.kiro/specs/*/design.md` one by one, and check that a test for the matching property actually exists (for the kit, `packages/kit/src/contract/index.ts`; for the ghost, `apps/noppera/test/*.pbt.test.ts` and `apps/noppera/test/copy.test.ts`; Deploy Baton is `apps/deploy-baton/test/*.pbt.test.ts`)

Report in this order: the number passed, the number failed, the counterexample (the smallest one, if any), and where the code differed from the spec.
