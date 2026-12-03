# Design Document: One Baton Kit

## Overview

判断は純粋関数、書き込みは1回の条件付きトランザクション。この2つに分けたので、判断は PBT で何千通りも試せ、保存先は契約テストを通せば差し替えられる。

```
 呼び出し側 ──> createBatonKit ──> decide()             … 純粋関数。次の状態と、1回ぶんの書き込みを決めるだけ
                     │
                     └──> BatonStore.commit(plan)       … 条件がすべて成り立てば全部書く。1つでも外れたら何も書かない
                             ├─ memoryStore             （テスト、ローカルのデモ）
                             └─ dynamoStore             （TransactWriteItems。実機では未確認）
 commit が ok ──> 未通知のホップを onArrive に渡し、渡せたら印を消す（at-least-once）
```

受け渡しに「途中」はない。状態は1回の commit で A から B に変わる。

## Architecture

### 1回の操作（`packages/kit/src/kit.ts` の `run`）

1. `idempotencyKey` の記録を引く。あれば、同じ要求なら記録した結果を返し（その前に未通知の知らせを出す）、違う要求なら `IDEMPOTENCY_MISMATCH`
2. バトンと行列を読む。無ければ `NO_TOKEN`。`pick` で `appReads` があれば、アプリの記録も読む
3. `decide()` を呼ぶ
4. 書き込みが無い（エラーで断った）なら、記録をもう一度引く（同じ要求の重複送信が先に確定していたら、その結果を返す）。無ければエラーを返す
5. `store.commit(plan)`。`ok` なら知らせを出して結果を返す。`conflict` なら 1 からやり直す（上限 5 回、超えたら `CONTENDED`）

記録を毎回引き直すのは、衝突の原因が「この要求自身がすでに確定していた」場合があるため。

### 書き込みの条件

- すべての書き込みは「バトンの `rev` が読んだときのまま」を条件にし、`rev` を1進める。行列に並ぶだけの書き込みも同じ。これで、どの並びも1つずつ実行した結果と同じになる（INV-6）
- 何も変えない成功（`already-holding` など）は、バトンには触らず、`idempotencyKey` の記録だけを書く（`rev` の条件なし。読んだ時点で正しかった答えなので、ほかの書き込みと競わせない）
- `version` はホップの数で、持ち主が替わったときだけ増える。`pick` の `expectVersion` が比べるのは `rev`

## Components and Interfaces

### 判断（`src/core/decide.ts`）

```ts
// 副作用なし。now と設定を引数で受けるので、PBT で時間も操れる
function decide<P>(state: TokenState<P>, queue: readonly Waiter[], cmd: Command, now: number,
                   cfg: KitConfig<P>, app?: Record<string, AppItem | null>): Decision<P>;

type Decision<P> = { outcome: Outcome; write: Omit<WritePlan<P>, "idempotency"> | null };
```

持ち主が替わる場所は、`decide` の中の `handover()` の1か所だけ。ここで必ずホップを1つ作り、相手が行列にいれば外す。

| 命令 | 決め方 |
|---|---|
| `claim` | 持ち主本人：`delivered` なら確認（ホップなし、`since` を更新）、それ以外は `already-holding`。ほかの人：`released`、受け取り期限切れ、保持期限切れで自分が行列の先頭、のどれかなら受け取る（自分の `notBefore` より前なら受け取らない）。それ以外は行列へ |
| `pass` | 持ち主以外は `NOT_HOLDER`。`to` あり：自分宛ては `SELF_PASS`、`directed` 以外は `WRONG_POLICY`、相手が `notBefore` 待ちなら `NOT_BEFORE`、それ以外は相手へ（`delivered`）。`to` なし：行列の先頭の受け取れる人へ（`delivered`）。いなければ `released` |
| `pick` | `expectVersion` が `rev` と違えば `CONTENDED`。持ち主本人は `SELF_PASS`。`rule.pick` が投げたら `RULE_REJECTED`。`handover` が真なら持ち主が替わる（`held`）。偽なら `payload` だけ変える。どちらも `appWrites` を同じ書き込みに入れ、読んだだけの記録を条件に入れる |
| `arrange` | 持ち主以外は `NOT_HOLDER`。`payload` を置き換え、`appWrites` を同じ書き込みに入れる |

### キット（`src/kit.ts`）

```ts
const kit = createBatonKit<P>({ store, config, now?, onArrive? });
kit.createToken({ tokenId, firstHolder, place?, payload })
kit.claim(tokenId, { participant, place?, idempotencyKey, notBefore? })
kit.pass(tokenId, { from, to?, idempotencyKey })
kit.pick(tokenId, { participant, place?, index, expectVersion, idempotencyKey, appReads? })
kit.arrange(tokenId, { from, payload, idempotencyKey, appWrites? })
kit.peek(tokenId, participant?)      // 何も変えない
kit.history(tokenId, { after?, limit? })
kit.flushNotices(tokenId)            // 失敗した知らせをもう一度出す
```

### 決まり（`policy: "pick"`）

```ts
interface PickRule<P> {
  // 純粋関数。判断の中で、やり直しのたびに呼ばれる。投げたら「この試みは認めない」で、何も書かれない
  pick(payload: P, index: number, ctx: { participant: string; now: number; app: Record<string, AppItem | null> }):
    { handover: boolean; payload: P; drawn: unknown; appWrites?: AppWrite[] };
}
type AppWrite = { key: string; expectRev: number | null; value: unknown }   // expectRev: null は「まだ無いこと」
              | { key: string; expectRev: number; delete: true };
```

### 保存先（`src/store/types.ts`）

```ts
interface BatonStore {
  load(tokenId): Promise<{ state: TokenState; queue: Waiter[] } | null>;
  create(state, genesis): Promise<"ok" | "exists">;
  commit(tokenId, plan: WritePlan): Promise<"ok" | "conflict">;   // 全部確定するか、何も書かないか
  getIdempotency(tokenId, key): Promise<{ requestHash: string; outcome: Outcome } | null>;
  hops(tokenId, opts?): Promise<Hop[]>;
  getApp(keys: string[]): Promise<Record<string, AppItem | null>>;
  pendingNotices(tokenId): Promise<Hop[]>;                        // まだ知らせていないホップ、古い順
  ackNotice(tokenId, version): Promise<void>;
}
```

- `memoryStore`：`commit` は条件をすべて確かめてから一括で書く
- `faultyStore(inner, nextFault)`：テスト用。`crashBeforeCommit`（何も書かずに投げる）、`crashAfterCommit`（書いてから投げる＝応答が消えた）、`spuriousConflict`（書かずに `conflict`）
- `dynamoStore`：単一テーブル。`commit` は1回の `TransactWriteItems`

| PK | SK | 中身 |
|---|---|---|
| `TOKEN#<id>` | `STATE` | `rev`、`state`（JSON） |
| `TOKEN#<id>` | `HOP#<version 10桁>` | ホップ（JSON）。追記だけ |
| `TOKEN#<id>` | `WAIT#<seq 12桁>` | 行列の1人（JSON）。`seq` は並んだときの `rev` で、順番になる |
| `TOKEN#<id>` | `MEMBER#<participant>` | 行列にいる印（二重に並ばないため） |
| `TOKEN#<id>` | `NOTICE#<version>` | まだ知らせていないホップ |
| `IDEM#<id>#<key>` | `IDEM` | `requestHash`、`outcome`、`ttl` |
| `APP#<key>` | `APP` | `rev`、`value`。消すときは墓標にして `rev` を進める |

トランザクションの中身：STATE の Put（条件 `rev = :expected`）、HOP と NOTICE の Put、行列の出入り、アプリの記録の Update／ConditionCheck、IDEM の Put（条件：まだ無い）。条件外れとトランザクションの衝突は `conflict`、それ以外の失敗（スロットリングなど）は例外として上げる。

## Data Models

```ts
type Status = "held" | "released" | "delivered";
interface Place { country: string; city?: string; lat?: number; lon?: number }   // lat/lon は小数1桁

interface TokenState<P = unknown> {
  tokenId: string;
  version: number;                  // ホップの数
  rev: number;                      // 書き込みのたびに +1。書き込みの条件
  holder: ParticipantId;            // 常に1人（INV-1）
  holderPlace: Place | null;
  status: Status;
  since: number;                    // いまの持ち主になった（または受け取りを確認した）時刻
  deliveryDeadline: number | null;  // delivered で deliveryLease があるときだけ
  payload: P;                       // アプリのもの。キットは中を見ない
  createdAt: number;
}
interface Waiter { participant: ParticipantId; place: Place | null; enqueuedAt: number; notBefore: number | null; seq: number }
interface Hop { version: number; from: ParticipantId | null; to: ParticipantId; fromPlace: Place | null; toPlace: Place | null; at: number; km: number }

type Outcome =
  | { result: "received"; hop: Hop | null }
  | { result: "queued"; position: number }
  | { result: "already-holding" }
  | { result: "handed"; hop: Hop }
  | { result: "waiting" }
  | { result: "picked"; handover: boolean; drawn: unknown; hop: Hop | null }
  | { result: "arranged" }
  | { error: "NOT_HOLDER" | "SELF_PASS" | "CONTENDED" | "IDEMPOTENCY_MISMATCH" | "WRONG_POLICY" | "RULE_REJECTED" | "NOT_BEFORE" | "INVALID_INPUT" | "NO_TOKEN" };

interface WritePlan<P = unknown> {
  expectRev: number | null;        // null は next が null のときだけ
  next: TokenState<P> | null;      // null：バトンは変えず、idempotency の記録だけ書く
  appendHop: Hop | null;
  dequeue: Waiter | null;
  enqueue: Waiter | null;
  appWrites: AppWrite[];
  appChecks: { key: string; expectRev: number | null }[];   // 読んだだけの記録の条件
  idempotency: { key: string; requestHash: string; outcome: Outcome };
}
```

## Correctness Properties

性質は `packages/kit/src/contract/index.ts` にあり、保存先を引数に取る（`runStoreContract`）。`packages/kit/test/props/memory-store.pbt.test.ts` がメモリ版に向けて回す。fast-check、既定 200 回、`PBT_RUNS` で変えられる。

### Property 1: 単純なモデルと一致する

*For any* claim・pass・名指しの pass・再送の並びについて、キットの結果と保存された状態は、持ち主・状態・行列だけを持つ単純なモデルと一致する。再送は同じ結果を返し、何も変えない。

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.7, 3.1, 3.2, 3.3, 3.4, 3.6, 5.1, 7.2（INV-1, INV-2, INV-3, INV-5）**

### Property 2: 期限と notBefore が不変条件を壊さない

*For any* 時間の経過を挟んだ claim・pass の並びについて、持ち主は常に1人で、持ち主はホップと一緒にだけ替わり、誰も自分の `notBefore` より前に受け取らない。

**Validates: Requirements 3.5, 12.3（INV-1, INV-3, INV-5）**

### Property 3: 受け取り期限

*For any* 受け取り期限と経過時間について、`delivered` のバトンを別の人が受け取れるのは、期限が切れた後だけ。

**Validates: Requirements 2.5, 12.2**

### Property 4: 保持期限

*For any* 保持期限と経過時間について、期限切れのバトンを受け取れるのは行列の先頭だけで、期限の前には誰も受け取れない。

**Validates: Requirements 2.6, 12.1**

### Property 5: 競合しても、ある直列順と同じ

*For any* 同時に投げた2〜4個の操作と、任意の割り込み順（fast-check の scheduler が決める）について、全員の結果と保存された状態は、どれかの順に1つずつ実行したときと同じ。

**Validates: Requirements 4.2, 4.3（INV-1, INV-6）**

### Property 6: 同時の claim と同時の作成

*For any* `released` のバトンへの同時の claim について、受け取るのはちょうど1人で、残りは行列に入る。同じ `tokenId` の同時の作成は、バトンを1つだけ作る。

**Validates: Requirements 1.3, 4.1（INV-1）**

### Property 7: クラッシュと再送

*For any* 確定前のクラッシュ・確定後のクラッシュ・偽の衝突を混ぜた操作の並びについて、同じキーで送り直せば、受け渡しは失われも重複もしない。確定前に落ちた操作は何も残さない。

**Validates: Requirements 5.1, 6.1, 6.2, 6.3（INV-2, INV-4）**

### Property 8: 同じ要求の重複と、違う要求の同じキー

*For any* 同時に複数届いた同じ要求について、全員が同じ結果を受け取り、ホップは多くても1つしか増えない。受け付けた要求と同じキーの違う要求は断られ、何も変えない。場所だけが違う再送は、同じ要求として扱う。

**Validates: Requirements 5.2, 5.5, 5.6（INV-2）**

### Property 9: 条件が1つでも外れた commit は何も書かない

*For any* 条件（`rev`、idempotency のキー、ホップの番号、行列の出入り、アプリの記録の書き込み・確認）のうち1つが外れた書き込みについて、保存先は何も変えない。

**Validates: Requirements 6.3（INV-4）**

### Property 10: 不正な ID

*For any* 文字列でない・空の参加者 ID（claim・pass・pick・arrange）と `idempotencyKey` について、要求は `INVALID_INPUT` で断られ、状態は変わらない。`createToken` は例外を投げる。

**Validates: Requirements 1.4, 14.1（INV-1）**

### Property 11: 場所

*For any* 入力（余計なキー、NaN、範囲外の数を含む）について、保存された `place` は4項目だけで、緯度経度は小数1桁。国のある場所は丸めて残り、国だけなら国だけ残り、国の無い場所は保存されない。距離は前後の場所の大圏距離で、どちらかに緯度経度が無ければ 0。

**Validates: Requirements 7.4, 11.1, 11.2, 11.4（INV-7）**

### Property 12: pick

*For any* pick・arrange の並び（古い `expectVersion`、範囲外、クラッシュと再送を含む）について、持ち主が替わるのは決まりが `handover` を返したときだけで、そのときホップがちょうど1つ増える。断られた pick は何も変えない。アプリの記録は、確定した pick の数だけ進む。同時の pick は1つだけ通る。

**Validates: Requirements 13.2, 13.3, 13.4, 13.5, 13.6, 13.7（INV-8, INV-4）**

### Property 13: アプリの記録

*For any* 競合の順について、決まりが読んだアプリの記録が確定の前に変わっていたら、その pick は確定しない。消して作り直した記録は、古い `rev` の書き手を受け付けない。

**Validates: Requirements 4.4, 13.5, 13.8**

### Property 14: 届いた知らせ

*For any* 操作の並びと、ハンドラの失敗の並びについて、知らせはホップが保存された後にだけ出て、最後にはすべてのホップについて順番に1回ずつ届く。応答が消えた受け渡しも、再送のときに知らされる。

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**

## Error Handling

| 結果 | 意味 | 呼び出し側がすること |
|---|---|---|
| `NOT_HOLDER`、`SELF_PASS`、`WRONG_POLICY`、`NOT_BEFORE`、`INVALID_INPUT`、`NO_TOKEN` | 要求が成り立たない | 送り直さない |
| `RULE_REJECTED` | アプリの決まりが断った（または決まりの書き込みが重複していた） | 送り直さない |
| `IDEMPOTENCY_MISMATCH` | 同じキーで違う要求 | キーを作り直す |
| `CONTENDED` | 混んでいてやり直しの上限に達した／`pick` で見ていた版が古い | 読み直して、新しいキーで送る |
| 例外（保存先の障害、注入したクラッシュ） | 確定したか分からない | 同じキーで送り直す |

エラーで断った要求は記録しない（INV-4）。確定した後の `onArrive` の失敗は、バトンの状態に影響しない。

## Testing Strategy

- **PBT**（上の14の性質）：`corepack pnpm --filter @one-baton/kit test:pbt`。保存のたびにフックで 200 回、タスクの後に 2,000 回
- **例**（`test/decide.test.ts`）：状態ごとに1つずつ、`decide` の結果を確かめる。渡し方が違うときの `WRONG_POLICY`（2.8、3.7）もここ
- **性質にしていない受け入れ基準**：`history` の合計（7.3）と `peek` の中身（9.1、9.2）は、性質の中で読み取りに使っているだけで、専用のテストは無い。idempotency の記録の保持期間（5.3）は DynamoDB の TTL の設定で、未確認
- **入力の細かい決まり**（要件には書いていない）：ID と `idempotencyKey` は200文字まで。`pick` の `index`・`expectVersion` が整数でない、`notBefore` が有限な数でない、`appReads` が文字列の配列でない、`arrange` の `appWrites` に同じキーが2つある、はどれも `INVALID_INPUT`。`policy` が `pick` でないのに `pick` が届いたら `WRONG_POLICY`。`peek` と `history` は、バトンが無ければ null。`city` は80文字で切る
- **壊して確かめる**：`rev` の条件を外す、期限を無視する、知らせを出さない、など12通りに実装を壊し、PBT が全部検出することを確かめた（12/3）。性質を足したら同じ確認をする
- **契約テストの公開**：`import { runStoreContract } from "@one-baton/kit/contract"`。自分の保存先に向ければ、同じ14の性質が回る
- **未確認**：`dynamoStore` に契約テストを向けた実行（AWS 待ち）
