# Implementation Plan: のっぺらぼう（Noppera）

## Overview

キットの核（`.kiro/specs/one-baton-kit`）の上に作る見本1。完了の印は、コードとテストがリポジトリにあり、`corepack pnpm -r test` と通しの確認が通っているものだけに付けている。基準値は仮で、本物の顔のデータで決め直す（タスク 9）。

## Tasks

- [x] 1. 顔の数字と一致度（純粋関数）
  - [x] 1.1 `face/pose.ts`：57チャンネル、真顔との差、57バイトの encode／decode、中央値
    - _Requirements: 2.3, 11.4, 11.10_
  - [x] 1.2 `face/match.ts`：`matchScore`、`strength`、`partReport`
    - _Requirements: 2.2, 2.6, 5.3_
  - [x] 1.3 性質のテスト（`test/match.pbt.test.ts`）
    - **Property 1, 2, 3, 4**（Property 6 のテストは `test/sliders.pbt.test.ts`）
    - **Validates: Requirements 2.2, 2.4, 2.5, 5.3, 11.4, 11.10**

- [x] 2. 1回の挑戦の決まりと進行
  - [x] 2.1 `game/rule.ts`：`attemptRule`（採点、3回まで、追い返した、奪う、前の顔を消す、10分の仮のお題）
    - _Requirements: 2.4, 2.7, 3.1, 3.2, 3.3, 3.4, 4.1, 4.3, 4.4, 4.5, 5.5_
  - [x] 2.2 `game/game.ts`：`attempt`（再送と読み直し）、`wear`、`view`
    - _Requirements: 2.9, 4.6, 5.3, 5.4, 5.6, 8.1, 8.2, 9.1_
  - [x] 2.3 性質のテスト（`test/rule.pbt.test.ts`）
    - **Property 7, 8, 9, 10, 11, 14**
    - **Validates: Requirements 2.7, 3.1, 3.2, 3.3, 3.4, 4.1, 4.4, 4.5, 4.6, 5.5, 8.1, 8.2, 8.4**
  - [x] 2.4 決まりを10通りに壊して、テストが全部検出することを確かめる

- [x] 3. スライダー
  - [x] 3.1 `face/sliders.ts`：7本 ⇔ 57個、`sliderView`
    - _Requirements: 6.3, 6.4_
  - [x] 3.2 スライダーの挑戦は表せる部分とだけ比べ、基準を +10。表せない顔は回数を減らさずに断る
    - _Requirements: 6.4, 6.5_
  - [x] 3.3 性質のテスト（`test/sliders.pbt.test.ts`、`test/rule.pbt.test.ts`）
    - **Property 5, 6, 13**
    - **Validates: Requirements 2.6, 6.3, 6.4, 6.5**

- [x] 4. サーバーと画面（localhost）
  - [x] 4.1 `server.ts`：静的ファイル、API、形と余計なキーの検証、点の記録
    - _Requirements: 2.4, 11.9, 11.10, 11.11_
  - [x] 4.2 カメラ（MediaPipe をブラウザで。モデルと wasm は自分の配信元から）と仮面
    - _Requirements: 2.1, 2.2, 11.3, 11.5, 11.6, 11.7, 11.8, 12.3_
  - [x] 4.3 画面：見る、真似る、判定（ずれた部位、残り回数）、奪った瞬間、自分の顔を決める、持ち主、通知、歴代の持ち主
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.3, 2.6, 2.8, 4.2, 4.7, 5.1, 5.2, 8.3, 9.1, 12.1_
  - [x] 4.4 カメラが使えないときに自動でスライダーへ。`?nocam`
    - _Requirements: 6.1, 6.2, 6.6_

- [x] 5. 審査員が一人で通せる流れ
  - `demo-*` の別トークンと早送り。見本の3人を追い返し、4人目が奪う。「もう一度奪いに行く」
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

- [x] 6. 英語表示
  - [x] 6.1 文言を `src/copy/ja.ts`・`en.ts` に集める。`?lang=` とブラウザの言語で選ぶ。呼び名はコードで保存
    - _Requirements: 10.1, 10.2, 12.2_
  - [x] 6.2 文言のテスト（`test/copy.test.ts`）
    - **Property 12**
    - **Validates: Requirements 10.1, 10.2, 10.3**

- [x] 7. Checkpoint：localhost で通す
  - `corepack pnpm -r test` が通る
  - `node e2e/solo.mjs --lang=ja` と `--lang=en` が通る（英語では日本語の文字が出ない）
  - 2ウィンドウの奪い合いを偽カメラで確かめた

- [ ] 8. 本番に出す（AWS の利用が決まってから）
  - [ ] 8.1 HTTPS で配信する（S3＋CloudFront）。iPhone の Safari でカメラと顔の追跡が動くことを確かめる
    - _Requirements: 11.8_
  - [ ] 8.2 保存先を DynamoDB にする（キットの tasks 7、8）。サーバーを止めても状態が残る
    - _Requirements: 9.3_
  - [ ] 8.3 持ち主を「都市の誰か」まで出す（配信元が推定した都市。位置情報 API は使わない）
    - _Requirements: 11.1_
  - [ ] 8.4 別々の2台の端末で、片方がかぶせた変顔をもう片方が真似て奪う

- [ ] 9. 基準値を本物の顔で決め直す
  - 本物の顔で、仮面の左右・首の向きと視線の符号・各値の幅を確かめて直す
  - 点の記録（`/api/attempts`）で10人分の「真似た／真似なかった」の点の分布を取り、真似なかった人の上位5% より上、真似た人の半分以上が届く所に、基準・スライダーの基準・強さの下限を置き直す
  - _Requirements: 2.5, 5.3, 6.4, 7.2_

- [ ] 10. 提出前の種まき
  - 同意をもらった友人に実際に遊んでもらい、最初に真似る顔を本物にする（偽の持ち主は作らない）
  - _Requirements: 7.4_

- [ ]* 11. お題の仮面を動かす（数コマの再生）、5秒の勝負で最高点を採る
  - いまは仮面は静止で、「これで勝負」＋3秒。余裕があれば

## Notes

- `*` の付いたタスクは任意
- 採点（`matchScore`）と基準値は、タスク 9 まで変えない
- 映像を保存・送信するコードは書かない。`scripts/guard-privacy.sh` がフックで止める
