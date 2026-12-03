# Tasks — One Baton Kit（＋サンプル2つ、動画、提出）

締切：2026-12-05 07:00 JST。**提出は 06:00 までに終える**（1時間は予備）。
前提：12/4 は丸一日使える。使えない場合は「切る線」から先に落とす。
順番の原則：キットと PBT を先に緑にする → 呪い → Deploy Baton → 動画。見た目の作り込みは最後。

## 12/3（木）午後〜夜

- [ ] 0. 準備（14:00–15:00）
  - pnpm workspace、TypeScript、vitest、fast-check を入れる。`packages/kit` `apps/curse` `apps/deploy-baton` `services/api` `infra` を作る
  - `.kiro/` をルートに置き、フックの trigger 名が Kiro で動くか、テスト用の保存で確かめる（hooks-plan.md の「確かめていない点」）
  - Kiro の PBT 機能が requirements.md から性質を拾えるか1回試す。拾えなければ手書きの PBT だけでいく
  - _Requirements: 10.1_

- [ ] 1. 型と `decide()`（15:00–16:30）
  - `core/types.ts`、`core/decide.ts`。claim / pass / ack / 期限切れ / directed をすべて純粋関数で
  - 例ベースのテストを状態ごとに1本ずつ
  - _Requirements: 2.1–2.7, 3.1–3.7, 12.1–12.3_

- [ ] 2. memoryStore と `createBatonKit`（16:30–17:30）
  - 読む → 決める → commit → conflict ならやり直し（上限5回）、idempotency、onArrive
  - _Requirements: 1.1–1.3, 4.3, 4.4, 5.1–5.3, 8.1–8.4, 9.1, 9.2_

- [ ] 3. PBT で不変条件を証明する（17:30–19:00）
  - モデルベース（INV-1〜5）、同時実行（INV-1, INV-6）、故障注入（INV-2, INV-4）、場所（INV-7）
  - 保存フックで `numRuns=200` が 10 秒以内に終わることを確かめる
  - 動画用：条件を外したブランチで反例が出る様子を録画しておく（ここで録るのが一番楽）
  - _Requirements: 4.1, 4.2, 6.1–6.3, 7.1, 7.2, 11.1, 11.2_

- [ ] 4. dynamoStore と契約テスト（20:00–22:00）
  - 単一テーブル、TransactWriteItems、`runStoreContract` を公開
  - 開発用アカウントの使い捨てテーブルで契約テストを `numRuns` 小さめで1回通す
  - _Requirements: 6.3, 10.2, 10.3_

- [ ] 5. API と基盤（22:00–24:00）
  - Lambda 1本（claim / pass / peek / history）、HTTP API、CloudFront（静的サイト＋ `/api/*`）、DynamoDB を Terraform で
  - CloudFront の viewer 地理ヘッダを API に渡す設定、丸めて `place` にする
  - `the-curse` を本番に作る（最初の持ち主は自分）
  - _Requirements: 7.3, 7.4, 11.1–11.4_

## 12/4（金）

- [ ] 6. 呪いのババ抜き：札の決まりとキットの pick（07:00–09:00）
  - 札の型、配る、ペアを捨てる、上がりの純粋関数。PBT で札の総数が変わらないことを確かめる
  - キットに `pick` と `arrange`、`appWrites` を足し、INV-8 の PBT を足す
  - _Requirements: 13, curse-old-maid 2, 5_

- [ ] 7. 呪いのババ抜き：引く・呪われる・罠を仕掛ける画面（09:00–12:00）
  - 試作 `prototype/index.html` の動きと文言を本番の形に移す（扇形、タップ2回、ためて返す、並べ替え、浮かせる、札ごとの顔の録画と仮面での再生、カメラなしの代わりの顔）
  - 引かれたときの通知（まずポーリング）と、ババを追いかけて引く流れ。先を越されたときの出し直し
  - _Requirements: curse-old-maid 1, 3, 4_

- [ ] 8. 旅の記録と英語モード（13:00–14:00）
  - 旅の記録ページ（距離、人数、年齢、通った都市）。`?lang=en`
  - _Requirements: curse-old-maid 7, 9_

- [ ] 9. 引かれた知らせ（14:00–15:30）**← 15:30 で終わらなければ切る**
  - 自分の手札から誰かが引いたら Web Push（誰が、どこを、何を、浮かせた札に釣られたか）
  - 切った場合：次に開いたときに届いていない知らせをまとめて出すだけにする
  - _Requirements: 8.1–8.4, curse-old-maid 7_

- [ ] 10. Deploy Baton（15:30–18:00）
  - `policy: "directed"`。CLI `baton status | take | pass <name>`、GitHub Actions の1ステップ（バトンを持っていなければ失敗）、状態を見る1ページ
  - 同じ API、別の `tokenId`（`deploy:<team>`）。キット側の変更はしない（変えたくなったらキットの設計ミスとして記録）
  - _Requirements: 3.3, 4.1, second-sample.md_

- [ ] 11. 本番に出して本物の旅を始める（18:00–19:00）
  - 友人などにリンクを送って本物の受け渡しを集める（送るのは自分で）。**偽のホップは入れない**。テスト用は `demo-*` の別トークン
  - スマホ2台、PC1台で受け渡しを通しで確認

- [ ] 12. 動画（19:00–23:00）
  - storyboard.md の順に撮る。字幕は英語、画面の日本語には英訳を添える
  - 2:50 に収めて YouTube に公開（限定公開ではなく公開）

- [ ] 13. 文書と仕上げ（23:00–01:00）
  - README の API 表（フックが生成）、スクリーンショット、Devpost の説明文（英語）、「Kiro をどう使ったか」（spec / steering / hooks / PBT の実例）
  - ライセンス（MIT）、`.kiro/` がルートにあることを確認してリポジトリを公開

## 12/5（土）

- [ ] 14. 提出（05:00–06:00）
  - 本番の受け渡しをもう一度確認、動画リンク、リポジトリ URL、カテゴリ Skeleton Crew で Devpost に提出
  - 提出画面のスクリーンショットを残す

## 切る線（遅れたらこの順で落とす）

1. AppSync Events（ポーリングのまま）
2. Web Push（画面での「戻ってきました」だけ）
3. Deploy Baton のページ（CLI と GitHub Actions だけ）
4. dynamoStore の契約テストの自動化（手動で1回通した記録だけ）

落とさないもの：PBT と不変条件、ババ抜きの引く・呪われる・罠を仕掛ける、英語字幕つきの動画。
