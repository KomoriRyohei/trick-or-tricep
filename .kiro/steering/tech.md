---
inclusion: always
---
# 技術

- 言語：TypeScript だけ（キット、API、画面）。Go は使わない（1言語にして1.5日で終わらせる）
- パッケージ：pnpm workspace。テストは vitest ＋ fast-check
- キット：`packages/kit`。依存は最小（本体は依存ゼロ、DynamoDB 版だけ `@aws-sdk/client-dynamodb`）
- 画面：Next.js（`output: "export"` の静的出力）。地図は Natural Earth 110m ＋ d3-geo。地図タイルや API キーは使わない
- API：API Gateway HTTP API ＋ Lambda（Node 22）1本
- 保存：DynamoDB 単一テーブル、オンデマンド。受け渡しは `TransactWriteItems` の条件付き書き込みだけで行う
- 配信：S3 ＋ CloudFront。`/api/*` を HTTP API に流し、viewer 地理ヘッダ（都市まで）を付ける
- リアルタイム：最初はポーリング 2 秒。余裕があれば AppSync Events
- 通知：Web Push（VAPID）。iOS はホーム画面に追加したときだけ届く
- 基盤：Terraform（`infra/`）。リージョン ap-northeast-1

## 書き方
- 判断は純粋関数（`decide`）に置き、時刻 `now` と設定は引数で受ける。`Date.now()` を判断の中で呼ばない
- 保存先に触るのは `BatonStore` 経由だけ。アプリから DynamoDB を直接触らない
- 受け渡しの操作には必ず `idempotencyKey` を付ける。再送では同じキーを使う
- 新しい性質を足したら、例のテストではなく PBT で書く
