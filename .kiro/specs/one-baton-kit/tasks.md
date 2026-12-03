# Implementation Plan: One Baton Kit

## Overview

締切は 2026-12-05 07:00 JST。順番の原則：キットと PBT を先に緑にする → 見本1（のっぺらぼう） → AWS への配信 → 見本2 → 動画。
完了の印は、コードとテストがリポジトリにあり、`corepack pnpm -r test` が通っているものだけに付けている。見本1のタスクは `.kiro/specs/noppera/tasks.md`。

## Tasks

- [x] 1. 作業場所を作る
  - pnpm workspace、TypeScript、vitest、fast-check。`packages/kit` と `apps/noppera`
  - _Requirements: 10.1_

- [x] 2. 型と判断の純粋関数
  - [x] 2.1 `core/types.ts`、`core/decide.ts`：claim・pass・受け取りの確認・期限切れ・名指し
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 12.1, 12.2, 12.3_
  - [x] 2.2 `core/place.ts`：場所の丸めと大圏距離
    - _Requirements: 7.4, 11.1, 11.2, 11.4_
  - [x] 2.3 状態ごとの例のテスト（`test/decide.test.ts`）
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 3. 保存先とキット本体
  - [x] 3.1 `BatonStore`、`memoryStore`、故障を入れる `faultyStore`
    - _Requirements: 6.3, 10.1_
  - [x] 3.2 `createBatonKit`：記録を引く → 読む → 決める → 1回の commit → やり直し（上限5回）
    - _Requirements: 1.1, 1.2, 1.3, 4.3, 4.4, 5.1, 5.2, 5.4, 5.5, 9.1, 9.2, 7.3_
  - [x] 3.3 届いた知らせ：未通知の印をホップと同じ commit で書き、知らせた後に消す
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_
  - [x] 3.4 入力の検証（空・null の ID を断る）
    - _Requirements: 1.4, 14.1, 14.2_

- [x] 4. pick と arrange、アプリの書き込み
  - [x] 4.1 `pick`（`rule.pick` を判断の中で呼ぶ）、`arrange`、`appWrites` を同じ commit に入れる
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7_
  - [x] 4.2 読んだだけのアプリの記録も確定の条件に入れる。消した記録の `rev` を巻き戻さない
    - _Requirements: 13.5, 13.8_

- [x] 5. 不変条件を PBT で確かめる（`src/contract/index.ts`、`runStoreContract`）
  - [x] 5.1 Property 1〜4：モデルとの一致、期限、notBefore
    - **Property 1, 2, 3, 4**
    - **Validates: Requirements 2.1–2.7, 3.1–3.6, 12.1–12.3**
  - [x] 5.2 Property 5, 6, 8：競合（fast-check の scheduler で割り込み順を決める）、同じ要求の重複
    - **Property 5, 6, 8**
    - **Validates: Requirements 1.3, 4.1, 4.2, 4.3, 5.2, 5.5, 5.6**
  - [x] 5.3 Property 7, 9：クラッシュと再送、条件が外れた commit
    - **Property 7, 9**
    - **Validates: Requirements 5.1, 6.1, 6.2, 6.3**
  - [x] 5.4 Property 10〜14：不正な ID、場所、pick、アプリの記録、届いた知らせ
    - **Property 10, 11, 12, 13, 14**
    - **Validates: Requirements 1.4, 4.4, 7.4, 8.1–8.5, 11.1, 11.2, 11.4, 13.2–13.8, 14.1**
  - [x] 5.5 実装を12通りに壊して、PBT が全部検出することを確かめる
    - _Requirements: 4.2, 6.3_

- [x] 6. Checkpoint：キットの核
  - `corepack pnpm --filter @one-baton/kit test:pbt` が exit 0。`PBT_RUNS=3000` でも通る
  - 別のエージェントに仕様とコードの食い違いを見させ、指摘10件を直した

- [ ] 7. DynamoDB 版
  - [x] 7.1 `dynamoStore`：単一テーブル、1回の `TransactWriteItems`
    - _Requirements: 6.3, 10.2_
  - [ ] 7.2 使い捨てのテーブルで契約テスト（`runStoreContract`）を通す
    - AWS の利用が決まってから。それまで `dynamoStore` は実機で未確認
    - _Requirements: 5.3, 10.2, 10.3_

- [ ] 8. HTTP API と基盤
  - [x] 8.1 静的サイト用の Terraform（S3＋CloudFront、`infra/site`）。未適用
  - [ ] 8.2 Lambda 1本と HTTP API、DynamoDB のテーブル。CloudFront の地理ヘッダから `place` を作る
    - _Requirements: 7.3, 11.1, 11.3_
  - [ ] 8.3 本番に配信し、別々の2台で受け渡しを確かめる

- [ ] 9. 見本2：Deploy Baton（`policy: "directed"`）
  - CLI `baton status | take | pass <name>`、GitHub Actions の1ステップ、状態を見る1ページ。`second-sample.md`
  - キット側を変えたくなったら、キットの設計の問題として記録する。参加者ごとの入力をそのまま受ける `attempt` への一般化は、ここで必要になったら行う
  - _Requirements: 3.3, 4.1_

- [ ]* 10. リアルタイムの更新（AppSync Events）
  - いまは画面が数秒ごとに読み直している。余裕があれば

- [ ] 11. 動画と提出
  - `storyboard.md` の順に撮る。字幕は英語。3分以内
  - 動画の「増えない・消えない」の場面は、`rev` の条件を外して PBT が反例を出す様子から撮る
  - Devpost の説明文（英語）、カテゴリ Skeleton Crew

## Notes

- `*` の付いたタスクは任意
- 性質のテストは design.md の Correctness Properties と1対1で対応する
- 不変条件そのものを変えたいときは、コードより先に requirements.md を変える（`.kiro/steering/invariants.md`）
