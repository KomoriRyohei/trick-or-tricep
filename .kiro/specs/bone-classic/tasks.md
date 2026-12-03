# Bone Classic: tasks

Order: pure core with its property tests, then the arena on the kit, then the request logic, then the page, then the hosts. Each task names the requirements and properties it covers. `[x]` means written; "not run" means the owner still has to run it (no shell was used while writing).

- [x] 1. Move the ghost: `apps/noppera` to `archive/noppera`; `pnpm-workspace.yaml` lists `archive/*`; edge imports follow it. _Requirements: 17.4_
- [x] 2. Package `apps/bone-classic` (package.json, tsconfig, vitest config). _Requirements: 17_
- [x] 3. Shared pure modules
  - [x] 3.1 `shared/poses.ts` (list, `poseAt`) with `pose-clock.pbt.test.ts` (P1)
  - [x] 3.2 `shared/score.ts` (`volumePoints`, `totalOf`) with `score.pbt.test.ts` (P2, P14)
  - [x] 3.3 `shared/moderation.ts`, `shared/names.ts` with `moderation.pbt.test.ts` (P5)
  - [x] 3.4 `shared/loudness.ts` with `loudness.pbt.test.ts` (P15)
  - [x] 3.5 `shared/poll.ts` with `poll.pbt.test.ts` (P16)
  - [x] 3.6 `shared/params.ts`, `shared/challenge.ts` with `challenge.pbt.test.ts` (P17)
- [x] 4. Judge: `judge/prompt.ts` (P6), `judge/parse.ts` (P3), `judge/house.ts` (P19), `judge/judge.ts` (P4)
- [x] 5. Game on the kit
  - [x] 5.1 `game/mic.ts`: take, check, release, expire, alarm time (P7, P8)
  - [x] 5.2 `game/belt.ts`: the rule (P10, P14)
  - [x] 5.3 `game/arena.ts`: state, take, shout, cheer, preview, record, cache, budget (P9 to P12)
  - [x] 5.4 `game/memory-storage.ts`: an in-memory object storage for Node and tests
- [x] 6. `http/api.ts`: `planBone` (P13)
- [x] 7. Page: `index.html`, `client/*`, `copy/en.ts`, skeleton (P18)
- [x] 8. `server.ts` (Node, house judge only), `apps/host` mounts it
- [x] 9. `apps/edge`: `arena-object.ts`, `router.ts`, `worker.ts`, `wrangler.jsonc`, `build/assets.ts`, `smoke.mjs` (P20)
- [x] 10. `e2e/play.mjs`, `eval/judge-eval.mjs`
- [x] 11. `scripts/guard-privacy.sh`, steering (`product`, `privacy`, `voice`, `structure`, `tech`, `run-checks`), README files
- [x] 12. Owner's first run (2026-12-04): `corepack pnpm install`, then the whole workspace.
  - 491 tests pass, after one fix by hand: `readParams`' digit limit made `?wait=99999999` fall back to 0 instead of clamping; the regex was widened (`^\d{1,12}$`). Type check clean. Privacy guard ok.
  - `wrangler dev` with the real model (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`): `apps/edge/smoke.mjs` 12 of 13 (the 13th is the Deploy Baton alarm check, which needs `--var BATON_HOLD_MS:3000`; expected). `e2e/play.mjs` 7 of 8 steps: the failing one was the first-screen layout (below).
  - `eval/judge-eval.mjs` (20 shouts, twice each): 40 of 40 runs in their band, 19 of 20 pairs identical. Mean bite: strong 41.3, praise 2.0, food 9.5, off-topic 2.0. Both moderated samples blocked. Finding: every strong sample came back as 39 or 42, so the top of the scale was not rare.
- [x] 13. Fixes from the first run, spec first (requirements 4.2, 13.2, 14.3, 14.3a, 14.6; design: the bite scale, the layout, P21 to P23)
  - [x] 13.1 First screen: at 390x844 the "Take the mic" button ended at y=885 and the score was below the fold; at 1280x720 the skeleton alone filled the screen. The SVG had its own height. Now `main` is one `svh` high, the skeleton is absolutely placed in a `1fr` box, controls and result are a column beside the stage on a wide screen, `has-result` hides the live lines and the stand on a phone, the record is collapsed on a phone. `e2e/play.mjs` checks it at both sizes, idle and with a result (P23)
  - [x] 13.2 `?name=` prefills the name field with the field's own rule: `validName` in `shared/names.ts`, `PageParams.name`, a property test (P21)
  - [x] 13.3 Bite scale: rubric bands and re-scored examples in `judge/prompt.ts`, a prompt test (P22), two obvious samples (band 15 to 30) in `eval/judge-eval.mjs`, which now has 22 samples
- [ ] 14. Owner: run the three checks again (tests, e2e, eval) after task 13. Not run by the author.
