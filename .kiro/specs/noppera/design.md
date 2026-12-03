# Design Document: のっぺらぼう（Noppera）

## Overview

- 1体ののっぺらぼう＝キットのバトン1つ（`tokenId: "noppera"`、`policy: "pick"`）。持ち主が常に1人で、奪い合いが同時に起きても1人しか奪えないことは、キットの核がそのまま保証する
- 顔は57個の数字。採点・強さ・スライダーは純粋関数で、サーバーとブラウザが同じコードを使う
- 1回の挑戦の決まり（3回まで、追い返した、奪う、10分の仮のお題）は、キットの判断の中で呼ばれる純粋関数 `attemptRule`。回数・点・通知・歴代の記録は、挑戦と同じ1回の書き込みで確定する
- いま動くのは localhost のデモ。保存はメモリで、サーバーを止めると消える

## Architecture

```
 ブラウザ（apps/noppera/src/client）                         サーバー（apps/noppera/server.ts）
 ┌──────────────────────────────┐                        ┌──────────────────────────────────────────┐
 │ camera.ts  MediaPipe → RawFace │                        │ POST /api/attempt  形を確かめる（57バイト） │
 │ pose.ts    真顔との差 → 57個   │ ── 57バイトだけ ──▶    │   game.attempt → kit.pick(rule = attemptRule) │
 │ match.ts   その場の一致度      │                        │      rule の中で matchScore（保存された顔と） │
 │ sliders.ts カメラなしの7本     │ ◀── 点・残り回数 ──    │      appWrites：回数、追い返した、代、通知     │
 │ mask.ts    仮面（SVG）         │                        │ POST /api/wear     game.wear → kit.arrange    │
 └──────────────────────────────┘                        │ GET  /api/state    game.view                  │
                                                           │ BatonStore = memoryStore                      │
                                                           └──────────────────────────────────────────┘
```

ビルドはない。`node server.ts` が画面と API を出し、ブラウザには `src/*.ts` を型だけ外して配る。

キットの `pick` は入力として整数しか受けないので、挑戦者の顔の数字は、要求ごとに作る決まり `attemptRule(token, { pose, src, name }, threshold)` に持たせ、その決まりでキットを作って `pick` する。決まりは純粋関数のままで、やり直しのたびに、そのとき保存されているお題に対して採点し直す。

## Components and Interfaces

### 顔の数字（`src/face/pose.ts`）

- 57チャンネル＝MediaPipe のブレンドシェイプ51（`_neutral` を除く）＋首の向き6（左右に向く、上下、左右にかしげる。正負を別のチャンネルに分ける）
- `toPose(face, rest)`：表情は `(値 − 真顔) ÷ max(0.25, 1 − 真顔)` を 0〜1 に切って 0〜255 に。首は真顔からの差を 0.6 ラジアンで頭打ちにする
- `encodePose`／`decodePose`：57バイト ⇔ base64 76文字。`decodePose` はちょうどその形以外に `null` を返す
- `medianPose`：数コマの中央値（1コマの乱れを捨てる）

### 一致度（`src/face/match.ts`）

`matchScore(target, attempt)`：チャンネルごとに「両方にある動き」と「どちらかにある動き」を重み付きで足し、

```
一致度 = round(100 × (Σ w·min(t, a') + 0.25) ÷ (Σ w·max(t, a') + 0.25))
```

- 0.06 未満は「動いていない」とみなす。`a'` は真似た値をお題に 0.1 だけ寄せたもの（追跡の揺れは減点しない）。まったく動かしていない部位には寄せない（真顔に点をやらない）
- 重み：`jawOpen` と首の向き6つは2、`eyeBlinkLeft`・`eyeBlinkRight`・`mouthPucker`・`mouthFunnel`・`browInnerUp`・`cheekPuff` は1.5、視線（`eyeLook*` の8つ）は0.5、ほかは1
- 両方とも動いていないチャンネルは点に関係しない。だから真顔で大きな変顔に挑むと数点、同じ顔なら100点
- `strength(pose) = Σ w·値`。貸せる顔は 1.5 以上
- `partReport(target, attempt)`：失った量がいちばん大きい部位（眉・目・視線・口・頬・首）と、よく合っていた部位

### スライダー（`src/face/sliders.ts`）

| スライダー | ＋側 | −側 |
|---|---|---|
| 眉 | browInnerUp | browDown 左右 |
| 目 | eyeWide 左右 | eyeBlink 左右 |
| 視線 | 画面の右を見る（eyeLookOutRight, eyeLookInLeft） | 左を見る |
| 口角 | mouthSmile 左右 | mouthFrown 左右 |
| 結ぶ／すぼめる | mouthPress 左右 | mouthPucker |
| 口の開き（0〜1） | jawOpen | — |
| 首の向き | headTurnRight | headTurnLeft |

`sliderPose(sliders)` で57個に、`slidersFrom(pose)` で戻す。`sliderView(pose) = sliderPose(slidersFrom(pose))` は「その顔のうちスライダーで表せる部分」。スライダーの挑戦はこれと比べる。

### 1回の挑戦の決まり（`src/game/rule.ts`）

`attemptRule(token, input, threshold)` が返す `PickRule` の中身：

1. いまのお題を決める：`open` なら `target`。`arranging` なら、期限の前は「顔がない」で断り、期限の後は `provisional`
2. スライダーの挑戦なら、お題を `sliderView` にする。その強さが 0.5 未満なら断る（回数は減らない）
3. この人のこの代での回数が3なら断る
4. `matchScore` で採点する。基準は `threshold`（スライダーは +10）
5. 届いた：`handover: true`。`payload` を `{ reign + 1, owner: 挑戦者, phase: "arranging", arrangeBy: now + 10分, target: null, provisional: 真似た顔 }` にする。`appWrites` で、前の代を閉じ、新しい代を作り、前の持ち主に「奪われた」通知を書く
6. 届かなかった：`handover: false`、`payload` はそのまま。`appWrites` で回数を +1。3回目なら、代の追い返した人数を +1 し、持ち主に「追い返した」通知を書く

断るときは例外を投げる。キットは何も書かない（`RULE_REJECTED`）。

### 進行（`src/game/game.ts`）

`createGame({ store, now, threshold })` が、サーバーとテストの両方から使う入口。

- `attempt(token, participant, input, key)`：記録済みの結果があればそれを返す（再送）。なければ読んで `pick`。ほかの人の書き込みと重なったら（`CONTENDED`）読み直して、いまのお題でもう一度。断られたら理由（`holder`、`no-face`、`no-tries`、`cannot`、`taken`）を返す
- `wear(token, participant, face, key)`：強さを確かめ、持ち主なら `arrange` でお題を置く
- `view(token, participant)`：画面に要るものをまとめて返す（お題、残り回数、追い返した人数、通知、歴代）

### API（`server.ts`）

| メソッド | パス | 中身 |
|---|---|---|
| GET | `/api/state?me=&token=` | `view` の結果に、`token`・`demo`（デモのトークンか）・`holders`（延べ人数）・`myName`（自分の呼び名のコード）を足したもの |
| POST | `/api/attempt` | `{ me, key, pose, src, token?, mimic? }`。これ以外のキーがあれば拒む |
| POST | `/api/wear` | `{ me, key, pose, src, token? }`。これ以外のキーがあれば拒む |
| POST | `/api/demo/start` | `{ me }`。本物の持ち主で顔を決め済みのときだけ、`demo-<me>-<n>` を作って早送りを始める |
| GET | `/api/attempts` | 点の記録（顔の数字と ID は無い） |

参加者 ID（`me`）はブラウザが作るランダムな文字列（英数字と `_` `-`、64文字まで）で、認証ではない。端末の数字は偽れる。デモの割り切り。

確認用の URL のパラメータ：`?me=`（参加者 ID を指定。1台で2人ぶん試す）、`?lang=`、`?nocam`、`?dg=cpu`（顔の追跡を CPU で）、`?rest=zero`（真顔を取らずにゼロから測る。静止画を偽カメラにした確認用）。真顔はページを開いている間は使い回し、「真顔を測り直す」で取り直せる。画面下の「数値を見る」は調整用。

### 画面（`src/client/main.ts`）

見る → 真似る（カメラ or スライダー）→ 判定 → 自分の顔を決める → 持ち主、の状態を出し分ける。カメラはタップでだけ開き、勝負が終わる・ページが隠れると止まる。文言は `src/copy/ja.ts` と `en.ts` だけに置く。

## Data Models

```ts
interface Face { t: string; src: "cam" | "slider" }       // t は57バイトの base64

interface GhostPayload {                                   // バトンの payload
  reign: number;                                           // 何代目か
  owner: string; ownerName: string | null;                 // ownerName は呼び名のコード（"handle:3" など）
  phase: "open" | "arranging";
  arrangeBy: number | null;                                // 顔を決める期限
  target: Face | null;                                     // お題
  provisional: Face | null;                                // 仮のお題（奪ったときの真似顔）
}
```

アプリの記録（キットの `appWrites` で書く。キーは `<token>:` で始まる）：

| キー | 値 |
|---|---|
| `<token>:reign:<n>` | `{ who, turnedAway, from, to, stealScore }`。顔の数字は無い |
| `<token>:try:<n>:<participant>` | `{ count, best }` |
| `<token>:inbox:<participant>` | 通知の配列（最大20）。`{ kind: "turned" \| "stolen", who, score, at, turnedAway }` |

点の記録（`dist/noppera/attempts.jsonl`、コミットしない）：`{ at, demo, src, score, limit, passed, triesLeft, mimic }`。

## Correctness Properties

性質は `apps/noppera/test/*.pbt.test.ts` にある（Property 12 だけ `test/copy.test.ts`）。fast-check、`PBT_RUNS` で回数を変えられる。

### Property 1: 点の範囲と満点

*For any* 2つの顔について、一致度は 0〜100 の整数。同じ顔どうしは 100。どのチャンネルも許容幅の中なら 100。

**Validates: Requirements 2.2, 2.4**

### Property 2: 真顔は通らない

*For any* 貸せる強さのある顔について、真顔で挑んだ点は 20 未満。動かしている部位がまったく違う顔は 30 未満。

**Validates: Requirements 2.5, 5.3**

### Property 3: 近づければ下がらない

*For any* お題と真似た顔について、1つのチャンネルをお題に近づけても点は下がらない。お題に無い強い動きを足すと下がり、お題の強い動きを落とすと下がる。

**Validates: Requirements 2.2, 2.6**

### Property 4: 顔の数字には数字しか入らない

*For any* 入力（壊れた読み取り、文字列、NaN）について、顔の数字はちょうど57個の 0〜255 の整数。57バイトの決まった形でないものは `decodePose` が拒む。真顔そのものは、どんな顔つきの人でも、まっさらな顔になる。

**Validates: Requirements 11.4, 11.10**

### Property 5: スライダーと57個の対応

*For any* スライダーの値について、57個にして戻すと元の値に戻る。各スライダーは自分のチャンネルだけを、左右同じ値で動かす。どの顔でも、そのスライダーで表せる部分はスライダーでぴったり作れる（100点）。

**Validates: Requirements 6.3, 6.4**

### Property 6: ずれた部位

*For any* スライダーで作った顔について、1本だけ動かして崩すと、その部位が「いちばんずれた部位」として返る。同じ顔には何も返らない。

**Validates: Requirements 2.6**

### Property 7: 単純なモデルと一致する

*For any* 挑戦（当たり・外れ、カメラ・スライダー）・顔を決める・時間の経過の並びについて、持ち主、何代目か、お題、残り回数、代ごとの追い返した人数は、単純なモデルと一致する。断られた挑戦（持ち主本人、顔がない、4回目）は何も書かない。届かなかった挑戦は持ち主もお題も変えない。開いている代は常に1つ。

**Validates: Requirements 2.7, 2.9, 3.1, 3.3, 3.4, 4.1, 4.4, 4.5, 5.4, 5.5, 5.6, 9.1**

### Property 8: 3回まで

*For any* 同時に投げた挑戦について、1人が同じ持ち主に確定させられる挑戦は3回までで、4回目からは断られる。追い返した人数は、3回使い切った人の数と同じ。

**Validates: Requirements 2.7, 3.1, 3.3**

### Property 9: クラッシュと再送で二重に数えない

*For any* 確定前後のクラッシュと偽の衝突を混ぜた挑戦の並びについて、同じキーで送り直しても、回数も追い返した人数も二重に数えない。

**Validates: Requirements 3.2**

### Property 10: 同時に届いても奪うのは1人

*For any* 同時に基準以上を出した2〜5人について、持ち主が替わるのはちょうど1回で、ほかの人は断られる。

**Validates: Requirements 4.6**

### Property 11: 10分ルール

*For any* 経過時間について、奪ってから10分より前はお題が無く、挑戦は回数を使わずに断られる。10分以後は、奪ったときの真似顔がお題になる。前の持ち主の顔は、奪った時点で、保存された `payload`・歴代の持ち主・通知のどこにも残らない。

**Validates: Requirements 1.4, 4.4, 5.5, 5.6**

### Property 13: 手で作った挑戦

スライダーの挑戦は、カメラなら通る近さでも、基準が10高いぶん通らないことがある。スライダーで表せる部分がほとんど無い顔への挑戦は断られ、回数は減らない。

**Validates: Requirements 6.4, 6.5**

### Property 14: 通知

3回とも届かなかった挑戦者と、奪った挑戦者について、持ち主に通知が1つずつ書かれる（呼び名のコード、点、追い返した人数）。通知に顔の数字は無い。

**Validates: Requirements 8.1, 8.2, 8.4**

### Property 12: 文言

日本語と英語の文言は同じキーを持ち、英語には日本語の文字が無い。呼び名のコードはどれも両方の言語で文字になる。

**Validates: Requirements 10.1, 10.2, 10.3**

## Error Handling

| 場面 | サーバーの返事 | 画面 |
|---|---|---|
| 形の違う顔の数字、余計なキー、点の申告 | 400 `bad request` | （画面からは起きない） |
| 持ち主本人の挑戦 | 409 `holder` | 「いまの持ち主はあなたです」 |
| 顔を決めている最中／一瞬差で奪われた | 409 `no-face`／`taken` | 「一瞬差で別の人が奪いました」 |
| 4回目の挑戦 | 409 `no-tries` | 「この持ち主にはもう挑めません」 |
| スライダーで表せない顔 | 409 `cannot` | 「この顔は手では真似できません」 |
| 弱い顔を送り出す（持ち主かどうかより先に確かめる） | 422 `too-plain` | 「それは真顔です」 |
| 持ち主でない人が顔を送り出す | 409 `not-holder` | 「送り出せませんでした」 |
| 混んでいて読み直しの上限に達した | 409 `busy` | 「混み合っています」 |
| カメラの拒否・故障・顔が見つからない | — | 理由を出してスライダーへ |

## Testing Strategy

- **PBT**：上の性質。`corepack pnpm --filter @one-baton/noppera test`。保存のたびにフックで回る
- **壊して確かめる**：決まりとスライダーを10通りに壊し、テストが全部検出することを確かめた（3回の上限を外す、失敗のたびに点を入れる、前の顔を残す、期限を見ない、など）
- **通しの確認**：`apps/noppera/e2e/solo.mjs`。ヘッドレスの Chrome でカメラを拒否し、スライダーへの切り替え → 奪う → 弱い顔は断られる → 送り出す → 早送り → 追い返す → 奪われる → 奪い返す、を日本語と英語で通す。英語では、どの画面にも日本語の文字が無いことを確かめる
- **性質にしていない受け入れ基準**：画面の表示と操作（Requirement 1、2.1〜2.3、4.2、5.1、5.2、6.1、6.2、7、12）は通しの確認（e2e）と目で確かめている。カメラの経路（2.1、2.8、11.3、11.6）は偽カメラでの手動の確認だけ
- **未確認**：本物の顔（基準値、仮面の左右、首の向きの符号）。iPhone の Safari。偽カメラは静止した顔写真だけ
