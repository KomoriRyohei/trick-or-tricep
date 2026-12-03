---
inclusion: always
---
# 技術

- 言語：TypeScript だけ（キット、サーバー、画面）。Node 24 以上（TypeScript を型を外すだけでそのまま実行する）
- パッケージ：pnpm workspace。この Mac では `corepack pnpm …` で動かす。テストは vitest ＋ fast-check
- キット：`packages/kit`。本体は依存ゼロ。DynamoDB 版だけ `@aws-sdk/lib-dynamodb` を使う（peer、任意）
- のっぺらぼう：`apps/noppera`。ビルドなし。`node server.ts` が画面と API を出し、ブラウザには同じ `src/*.ts` を型だけ外して配る。だからブラウザに届くコードは「型を消すだけで動く構文」に限る（enum、namespace、パラメータプロパティは使わない。import は `.ts` 付きの相対パス）
- 顔の解析：MediaPipe FaceLandmarker をブラウザで動かす。モデルと wasm は `scripts/build-site.sh` で一度だけ取り、自分の配信元から出す
- 保存：いまはメモリ（`memoryStore`）。本番は DynamoDB 単一テーブルの `TransactWriteItems`（`dynamoStore`。書いてあるが実機では未確認）
- 配信：いまは localhost だけ。S3＋CloudFront の Terraform は `infra/site` にある（未適用）。AWS のリソースは本人の OK が出るまで作らない

## 書き方
- 判断は純粋関数（キットの `decide`、のっぺらぼうの `attemptRule`・`matchScore`）に置き、時刻 `now` は引数で受ける。判断の中で `Date.now()` を呼ばない
- 保存先に触るのは `BatonStore` 経由だけ
- 受け渡しの操作には必ず `idempotencyKey` を付ける。再送では同じキーを使う
- 新しい決まりを足したら、例のテストではなく PBT で書く。書いたら、わざと壊してテストが落ちることを一度確かめる
- 採点（`matchScore`）と基準値（60、+10、強さ 1.5）は、本物の顔のデータで決め直すまで変えない
