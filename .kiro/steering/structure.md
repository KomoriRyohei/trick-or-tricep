---
inclusion: always
---
# 構成

```
packages/kit/
  src/core/          # types.ts, decide.ts（純粋関数）, distance.ts, place.ts（丸め）
  src/store/         # types.ts（BatonStore）, memory.ts, dynamodb.ts, faulty.ts（テスト用の故障注入）
  src/realtime/      # polling.ts, appsync-events.ts
  src/kit.ts         # createBatonKit（読む→決める→commit→やり直し→onArrive）
  src/index.ts       # 公開 API。README の API 表はここの JSDoc から生成する
  test/props/        # *.pbt.test.ts（不変条件）
  test/contract/     # runStoreContract（公開する）
apps/curse/          # 呪いのババ抜き（Next.js 静的出力）
  src/copy/          # ja.ts, en.ts（文言はここだけ。voice.md が効く）
apps/deploy-baton/   # CLI, GitHub Actions のステップ, 状態ページ
services/api/        # Lambda ハンドラ（両アプリ共通。tokenId で分ける）
infra/               # Terraform
scripts/api-table.ts # README の API 表を生成
prototype/           # 別セッションの試作。触らない
.kiro/
  specs/one-baton-kit/   specs/curse-old-maid/
  steering/   hooks/
```

- テストファイル名：不変条件は `*.pbt.test.ts`、それ以外は `*.test.ts`
- `apps/*` は `packages/kit` を import してよいが、逆は禁止
- `prototype/` は読んでもよいが、書き換えない
