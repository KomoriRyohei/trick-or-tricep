---
inclusion: manual
---
# 確かめる（/run-checks）

このリポジトリが約束を守っているかを、次の順で確かめて、結果を短く報告してください。失敗したら、そこで止めて原因を調べてください。テストを飛ばしたり弱めたりしないでください。

1. `corepack pnpm -r test`：キットの不変条件（INV-1〜8）と、のっぺらぼうの決まりのテスト
2. `PBT_RUNS=2000 corepack pnpm -r test`：同じテストを、性質ごとに2,000回
3. `./scripts/guard-privacy.sh`：アプリのコードが映像を残したり送ったりしないこと
4. `corepack pnpm --filter @one-baton/kit exec tsc --noEmit` と `corepack pnpm --filter @one-baton/noppera exec tsc --noEmit`
5. `.kiro/specs/*/design.md` の Correctness Properties を1つずつ読み、対応する性質のテストが実在することを確かめる（キットは `packages/kit/src/contract/index.ts`、のっぺらぼうは `apps/noppera/test/*.pbt.test.ts` と `apps/noppera/test/copy.test.ts`）

報告は、通った数・落ちた数・反例（あれば最小のもの）・spec と違っていた所、の順に。
