---
inclusion: always
---
# 構成

```
packages/kit/                 # @one-baton/kit
  src/core/                   # types.ts, decide.ts（純粋関数）, place.ts（場所の丸めと距離）
  src/store/                  # types.ts（BatonStore）, memory.ts, dynamodb.ts, faulty.ts（テスト用の故障注入）
  src/kit.ts                  # createBatonKit（記録を引く→読む→決める→1回の commit→やり直し→知らせる）
  src/contract/index.ts       # runStoreContract：INV-1〜8 の性質。保存先を引数に取る（公開）
  src/index.ts                # 公開 API
  test/props/                 # *.pbt.test.ts（契約テストを memoryStore に向ける）
  test/decide.test.ts         # 状態ごとの例
apps/noppera/                 # @one-baton/noppera（見本1）
  server.ts                   # ローカルのサーバー：静的ファイルと API。保存はメモリ
  index.html
  src/face/                   # pose.ts（57個の数字）, match.ts（一致度・強さ・ずれた部位）, sliders.ts
  src/game/                   # rule.ts（1回の挑戦の決まり）, game.ts（キットの上の進行）
  src/client/                 # camera.ts, mask.ts, main.ts（画面）
  src/copy/                   # ja.ts, en.ts（文言はここだけ。voice.md が効く）, who.ts（呼び名のコード）, index.ts（言語の選択）
  test/                       # *.pbt.test.ts（性質）, copy.test.ts（文言）
  e2e/                        # ヘッドレス Chrome での通しの確認
infra/site/                   # Terraform（S3＋CloudFront。未適用）
scripts/                      # build-site.sh, deploy-site.sh, guard-privacy.sh
prototype/                    # 試作（1ファイルの HTML）。本番のコードではない
archive/                      # 使わなくなった案と古い計画
.kiro/
  specs/one-baton-kit/        # requirements.md, design.md, tasks.md
  specs/noppera/              # requirements.md, design.md, tasks.md
  steering/   hooks/
```

- テストファイル名：性質は `*.pbt.test.ts`、例は `*.test.ts`
- `apps/*` は `packages/kit` を import してよいが、逆は禁止
- `dist/`（取ってきたモデル、点の記録）と `node_modules/` はコミットしない
