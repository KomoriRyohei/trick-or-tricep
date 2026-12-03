# Design — One Baton Kit

## 全体

```
 ブラウザ / CLI ──HTTP──> API (Lambda, Node 22) ──> createBatonKit ──> decide()  … 純粋関数。次の状態を決めるだけ
                                                         │
                                                         └──> BatonStore.commit()  … 条件付きで不可分に書く
                                                                 ├─ memoryStore   （テスト、ローカル）
                                                                 └─ dynamoStore   （本番：TransactWriteItems）
 commit 成功 ──> onArrive ハンドラ（Web Push / Slack など。at-least-once）
 画面の更新 ──> Realtime アダプタ（最初はポーリング 2 秒。余裕があれば AppSync Events）
```

要点：**判断は純粋関数、書き込みは1回の条件付きトランザクション**。この2つに分けたので、
判断は PBT で何万通りも試せ、保存先は契約テストだけ通せば差し替えられる。
地図の上を呪いが「飛ぶ」のは画面の演出で、状態は一瞬で A → B に変わる。飛んでいる途中の状態はない。

## 型（packages/kit/src/core/types.ts）

```ts
type ParticipantId = string;           // ランダム UUID。本名・メールは入れない
type Place = { city: string; country: string; lat: number; lon: number }; // lat/lon は小数1桁
type Status = "held" | "released" | "delivered";

interface TokenState<P = unknown> {
  tokenId: string;
  version: number;                     // = 最後のホップの version
  holder: ParticipantId;               // 常に1人（INV-1）
  holderPlace: Place | null;
  status: Status;
  since: number;                       // 今の持ち主になった時刻（ms）
  deliveryDeadline: number | null;     // delivered のときだけ
  payload: P;                          // アプリ固有（寄せ書きの本文など）
  createdAt: number;
}

interface Waiter { participant: ParticipantId; place: Place | null; enqueuedAt: number; notBefore: number | null; }

interface Hop { version: number; from: ParticipantId | null; to: ParticipantId;
  fromPlace: Place | null; toPlace: Place | null; at: number; km: number; }

type Command =
  | { kind: "claim"; participant: ParticipantId; place: Place | null; idempotencyKey: string; notBefore?: number }
  | { kind: "pass";  from: ParticipantId; to?: ParticipantId; idempotencyKey: string }
  | { kind: "pick";  participant: ParticipantId; place: Place | null; index: number; expectVersion: number; idempotencyKey: string }  // Requirement 13
  | { kind: "arrange"; from: ParticipantId; payload: unknown; idempotencyKey: string };

type Outcome =
  | { result: "received"; hop: Hop | null }          // ack のときは hop: null
  | { result: "queued"; position: number }
  | { result: "already-holding" }
  | { result: "handed"; hop: Hop }
  | { result: "waiting" }                            // 渡す相手がいない。持ち主のまま released
  | { result: "picked"; handover: boolean; drawn: unknown; hop: Hop | null }   // pick
  | { result: "arranged" }
  | { error: "NOT_HOLDER" | "SELF_PASS" | "CONTENDED" | "IDEMPOTENCY_MISMATCH" };
```

## 判断（packages/kit/src/core/decide.ts）

```ts
// 副作用なし。now と設定を引数で受けるので、PBT で時間も操れる
function decide(state: TokenState, queue: Waiter[], cmd: Command, now: number, cfg: KitConfig):
  { outcome: Outcome; write: WritePlan | null };

interface WritePlan {
  expectVersion: number;               // 条件：読んだ時の version のまま
  next: TokenState;
  appendHop: Hop | null;               // version = expectVersion + 1
  dequeue: ParticipantId | null;       // 条件：まだ行列にいる
  enqueue: Waiter | null;              // 条件：まだ行列にいない
  idempotency: { key: string; requestHash: string; outcome: Outcome };
  appWrites: AppWrite[];               // アプリの条件付き書き込み。同じトランザクションで確定（13.5）
}

// policy: "pick" のときにアプリが渡す純粋関数。decide() の中で呼ぶので PBT で一緒に試せる
interface PickRule<P> { pick(payload: P, index: number): { handover: boolean; payload: P; drawn: unknown } }
```

`createBatonKit` の1回の操作：
1. `idempotencyKey` を引く。あれば記録した `outcome` を返す（5.1）。ハッシュ違いなら `IDEMPOTENCY_MISMATCH`
2. `state` と `queue` を読む → `decide()`
3. `write` が null なら `outcome` を返す（peek、already-holding、エラー）
4. `store.commit(write)` → `ok` なら `onArrive` を呼んで返す。`conflict` なら 2 からやり直し（上限 5 回、4.3）

## 保存先（packages/kit/src/store/types.ts）

```ts
interface BatonStore {
  load(tokenId: string): Promise<{ state: TokenState; queue: Waiter[] } | null>;
  create(state: TokenState, genesis: Hop): Promise<"ok" | "exists">;
  commit(tokenId: string, plan: WritePlan): Promise<"ok" | "conflict">;  // すべて確定 or 何もしない（6.3）
  getIdempotency(key: string): Promise<{ requestHash: string; outcome: Outcome } | null>;
  hops(tokenId: string, opts: { after?: number; limit: number }): Promise<Hop[]>;
}
```

### memoryStore
Map で持ち、`commit` は条件を確かめてから一括で差し替える。テストではこれを `faultyStore(inner, faults)` で包む：
- `crashBeforeCommit`：例外を投げ、何も書かない
- `crashAfterCommit`：書いてから例外を投げる（応答が消えた状況）
- `spuriousConflict`：書かずに `conflict` を返す

### dynamoStore（単一テーブル `baton`、オンデマンド）

| PK | SK | 中身 |
|---|---|---|
| `TOKEN#<id>` | `STATE` | holder, version, status, since, deliveryDeadline, holderPlace, payload, totals（km, hops） |
| `TOKEN#<id>` | `HOP#<version 10桁0埋め>` | Hop |
| `TOKEN#<id>` | `WAIT#<enqueuedAt>#<participant>` | Waiter |
| `TOKEN#<id>` | `MEMBER#<participant>` | 行列に入っている印（二重登録防止、INV-5） |
| `IDEM#<key>` | `IDEM` | requestHash, outcome, ttl（24h 以上、5.3） |

`commit` は1回の `TransactWriteItems`：
1. `Update STATE` 条件 `version = :expect`
2. `Put HOP#<expect+1>` 条件 `attribute_not_exists(PK)`（ホップの重複を二重に防ぐ）
3. 行列から外すなら `Delete WAIT#…` と `Delete MEMBER#…` 条件 `attribute_exists(PK)`
4. 並ぶなら `Put WAIT#…` と `Put MEMBER#…` 条件 `attribute_not_exists(PK)`
5. `Put IDEM#<key>` 条件 `attribute_not_exists(PK)`

`TransactionCanceledException` で条件が外れたら `conflict`。`ClientRequestToken` に `idempotencyKey` を入れ、SDK の自動再送でも二重確定しないようにする（DynamoDB 側の保持は約10分。長い分は IDEM 行が担う）。
行列は `Query PK = TOKEN#<id>, begins_with(SK, "WAIT#")` で古い順。デモの規模では十分。

## onArrive

`commit` が `ok` のあと、ホップがあれば `{ tokenId, version, to, toPlace, hop }` でハンドラを呼ぶ。
失敗したら `NOTIFY#<tokenId>#<version>` を書いておき、次の操作のついでに再試行する（スケジューラを持たない）。
受け手は `tokenId + version` で重複を除く（8.4）。

## Realtime

`subscribe(tokenId, cb)` をアダプタにする。
- `pollingRealtime`（最初に作る）：`peek` を 2 秒ごと
- `appsyncEventsRealtime`（余裕があれば）：commit 後に Lambda から AppSync Events のチャンネル `/baton/<tokenId>` に publish、ブラウザは WebSocket で購読

## HTTP API（services/api、API Gateway HTTP API ＋ Lambda 1本）

| メソッド | パス | キット |
|---|---|---|
| POST | `/tokens/{id}/claim` | `claim` |
| POST | `/tokens/{id}/pass` | `pass` |
| GET | `/tokens/{id}` | `peek` |
| GET | `/tokens/{id}/history?after=&limit=` | `history` |

- `idempotencyKey` はクライアントが操作ごとに UUID を作り、ヘッダ `Idempotency-Key` で送る。再送のときは同じ値
- `participant` はブラウザの localStorage にある UUID を `X-Participant` で送る（認証ではない。デモの割り切りを README に明記）
- `place` はクライアントから受けない。CloudFront のヘッダ `CloudFront-Viewer-City` / `-Country` / `-Latitude` / `-Longitude`（IP からの推定）を API が丸めて作る（privacy.md）

## テスト設計

### PBT（fast-check、`packages/kit/test/props/`）

1. **モデルベース**（`fc.commands`）：3〜8 人の参加者、claim / pass / pass(to) / 再送 / 時間を進める、をランダムに並べる。
   単純なモデル（配列とカウンタ）と実装を突き合わせ、各ステップの後に INV-1〜5 を確かめる。
2. **同時実行**（`fc.scheduler`）：同じ瞬間に N 個の操作を投げ、Promise の解決順を fast-check に決めさせる。
   どの順でも INV-1 と INV-6（ある直列順の結果と一致）を確かめる。
3. **故障注入**：`faultyStore` の故障をランダムに混ぜ、落ちたら同じ `idempotencyKey` で再送する。INV-2 と INV-4 を確かめる。
4. **場所**：任意の `place` を入れて、保存されたものが小数1桁で、余計な項目がないこと（INV-7）。

`numRuns` は保存時のフックで 200、タスク後と CI で 2,000。反例は fast-check の縮小で最小手順になる。

### 契約テスト（`runStoreContract(store)`）
上の 1〜3 を、`BatonStore` を引数にして公開する。memoryStore は毎回、dynamoStore は開発用アカウントの使い捨てテーブルで `numRuns` を小さくして手動で回す。

### 壊して見せる（動画用）
`commit` の条件 `version = :expect` を外したブランチで PBT を回し、「2人が同時に受け取り、持ち主が2人になる」反例が出ることを録画する。本物の失敗を見せる。

## エラーと HTTP

| outcome | HTTP |
|---|---|
| received / handed / waiting / queued / already-holding | 200 |
| NOT_HOLDER / SELF_PASS | 409 |
| IDEMPOTENCY_MISMATCH | 422 |
| CONTENDED | 503（クライアントは同じキーで再送） |


## 12/3 追加：pick（呪いのババ抜き用）

- 呪いのババ抜きでは、ババの持ち主の手札をバトンの `payload` に置く。引く人は `pick` で位置を指し、`rule.pick` がその札を抜いて、ババなら `handover: true` を返す
- 見ていた手札が古ければ `CONTENDED`。画面は新しい手札を出し直して選ばせる。だから同じ札を2人が引くことはない
- ババ以外を引いたときは持ち主が替わらないので、ホップは増やさず `version` だけ進める（INV-3 のホップの連続性は「持ち主が替わった操作」についてのもの。`pick` の非 handover は `stateVersion` として別に数える）
- 引いた人の手札の更新は `appWrites` で同じトランザクションに入れる。DynamoDB の TransactWriteItems は100件まで入るので足りる
- Deploy Baton は `pick` を使わない。キットの変更が見本1のための特例に見えないよう、README では「渡すかどうかを中身で決める policy」として説明する
