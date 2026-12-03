# One Baton Kit — 世界に1つしかないものを、人から人へ

世界に1つしかないものを、増やさず、なくさず、人から人へ渡すためのスターターキット（exactly-one / exactly-once handoff）。
「いま持っているのは必ず1人だけ」「渡すときに2つに増えない、途中で消えない」を、同時アクセス・再送・クラッシュがあっても守る。
この約束は Kiro の spec（EARS）に書き、プロパティベーステスト（PBT）で証明し、保存のたびにフックで走らせる。
同じキットから作ったサンプルが2つある。世界に1つだけの呪いが人から人へ飛んでいく「呪いのババ抜き」と、チームに1本だけのデプロイ権を渡す「Deploy Baton」。

> **One Baton Kit** is a starter kit for passing one thing that exists only once — never duplicated, never lost — proven by Kiro specs and property-based tests.
> Fork it, and your “one thing” (a curse, a deploy lock, a relay baton) gets exactly-once handoff for free.

## カテゴリ

**Skeleton Crew**（1つのテンプレート ＋ そこから作った2つのアプリ）。

## キットとサンプル

| | 何か | 渡し方 | 見せたいこと |
|---|---|---|---|
| `packages/kit` | One Baton Kit 本体 | — | 不変条件（常に持ち主は1人）、ストレージ差し替え、PBT |
| `apps/curse` | 呪いのババ抜き（Curse Old Maid） | 引いた札で決まる（pick） | 知らない誰かの手札から1枚引く。ババを引いたら罠を仕掛けて次の誰かに引かせる |
| `apps/deploy-baton` | Deploy Baton | 名前を指して渡す（directed） | 同じキットでハロウィンでない用途。CI 2本が競っても勝つのは1本 |

## キットの API（概要）

```ts
const kit = createBatonKit({ store: dynamoStore({ table }), policy: "queue" });
await kit.createToken({ tokenId: "the-curse", firstHolder, payload });
await kit.claim("the-curse", { participant, place, idempotencyKey });   // 受け取る or 並ぶ
await kit.pass("the-curse", { from, to?, idempotencyKey });             // 次へ渡す
const status = await kit.peek("the-curse", { participant });            // あと何人か
kit.onArrive("the-curse", (arrival) => notify(arrival));                // 届いたとき（at-least-once）
const log = await kit.history("the-curse", { limit: 50 });              // 旅の記録
```

<!-- api-table:start -->
<!-- フック readme-api-table-after-task が packages/kit/src/index.ts から自動生成する。手で書かない。 -->
<!-- api-table:end -->

## ファイル地図

```
README.md                         この文書
second-sample.md                  2つ目のサンプルの候補3つと選んだ理由
storyboard.md                     動画（2:50）の絵コンテ
hooks-plan.md                     フックの説明と、確かめていない点
.kiro/
  steering/
    product.md   tech.md   structure.md
    invariants.md                 exactly-once の約束（always）
    voice.md                      呪いの文言の口調（fileMatch：文言ファイル）
    privacy.md                    市区町村まで、個人情報なし（always）
  specs/
    one-baton-kit/                キット本体：requirements / design / tasks（12/3→12/5 の作業順）
    curse-old-maid/               サンプル1：requirements（設計とタスクも同じファイル）
  hooks/dev.json                  保存で PBT、タスク後に API 表を更新 ほか
prototype/                        別セッションの試作（このプランからは触らない）
```

実装が始まったら `packages/` `apps/` `services/` `infra/` が増える（`.kiro/steering/structure.md` 参照）。
提出時はこのフォルダをそのまま公開リポジトリのルートにし、`/.kiro` をルートに置く。
