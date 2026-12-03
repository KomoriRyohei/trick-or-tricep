# Requirements — One Baton Kit

## はじめに

世界に1つしかないもの（以下「バトン」）を、人から人へ渡すためのキット。
キットが守る約束は2つだけ：**いつ見ても持ち主はちょうど1人**、**1回の受け渡しはちょうど1回だけ起きる**。
同時アクセス、同じ要求の再送、処理の途中のクラッシュがあっても、この2つは破れない。

用語：
- **バトン（token）**：渡されるもの。`tokenId` で1つに決まる
- **参加者（participant）**：ブラウザやCLIごとのランダムID。本名やメールではない
- **持ち主（holder）**：いまバトンを持っている参加者。常に1人
- **状態（status）**：`held`（持ち主が受け取り済み）／`released`（持ち主が手放したが、次の人はまだいない）／`delivered`（次の人に割り当てたが、本人はまだ見ていない）
- **ホップ（hop）**：1回の受け渡しの記録。`version` が1ずつ増える
- **行列（queue）**：バトンを待っている参加者の並び
- **渡し方（policy）**：`queue`（行列の先頭へ）／`directed`（名前を指した相手へ）／`attempt`（参加者が試した中身をアプリの決まりが判定し、渡るかが決まる）／`pick`（`attempt` の特別な場合。持ち主の `payload` から1つ引き、何を引いたかで渡るかが決まる）

正確な言い方：**状態の遷移は exactly-once、通知（onArrive）は at-least-once**。通知は `version` で重複を除ける。

## Requirement 1：バトンを作る

**User Story：** 開発者として、世界に1つのバトンを作りたい。最初から持ち主が1人いる状態で始めたいから。

1.1 WHEN `createToken` が新しい `tokenId` で呼ばれたとき THE SYSTEM SHALL 持ち主を `firstHolder` の1人、`version` を 0、状態を `held` としてバトンを作り、`version` 0 のホップ（genesis）を記録する。
1.2 IF 同じ `tokenId` のバトンがすでにあるとき THEN THE SYSTEM SHALL 何も変えず、既存のバトンを返す。
1.3 WHEN 同じ `tokenId` で `createToken` が同時に複数呼ばれたとき THE SYSTEM SHALL バトンをちょうど1つだけ作る。

## Requirement 2：受け取る・並ぶ（claim）

**User Story：** 参加者として、バトンが空いていれば受け取り、空いていなければ並びたい。

2.1 WHEN 状態が `released` のバトンに `claim` したとき THE SYSTEM SHALL 呼んだ参加者を新しい持ち主にし、状態を `held` にし、ホップを1つ記録し、結果 `received` を返す。
2.2 WHEN 状態が `held` で持ち主の保持期限（`maxHold`）が切れていないバトンに、持ち主でない参加者が `claim` したとき THE SYSTEM SHALL その参加者を行列の最後に加え、結果 `queued` と行列での位置を返す。
2.3 WHEN 状態が `delivered` で、割り当てられた本人が `claim` したとき THE SYSTEM SHALL 状態を `held` にし、ホップは増やさず、結果 `received` を返す（受け取りの確認）。
2.4 WHEN 持ち主本人が `claim` したとき THE SYSTEM SHALL 何も変えず、結果 `already-holding` を返す。
2.5 WHEN 状態が `delivered` で受け取り期限（`deliveryLease`）が切れたバトンに、別の参加者が `claim` したとき THE SYSTEM SHALL その参加者を新しい持ち主にし、ホップを1つ記録する。
2.6 WHEN 状態が `held` で `maxHold` が切れ、行列に誰かいるとき、行列の先頭の参加者が `claim` したとき THE SYSTEM SHALL その参加者に渡し、行列から外す。
2.7 IF すでに行列にいる参加者がもう一度 `claim` したとき THEN THE SYSTEM SHALL 行列に二重に入れず、現在の位置を返す。

## Requirement 3：渡す（pass）

**User Story：** 持ち主として、バトンを次の人に渡したい。誰もいなければ、来るまで持っていたい。

3.1 WHEN `policy` が `queue` で持ち主が `pass` し、行列に受け取れる参加者がいるとき THE SYSTEM SHALL 行列の先頭の受け取れる参加者を新しい持ち主にし、その参加者を行列から外し、ホップを記録することを、1回の不可分な操作で行う。
3.2 WHEN 持ち主が `pass` し、受け取れる参加者がいないとき THE SYSTEM SHALL 持ち主を変えずに状態を `released` にし、結果 `waiting` を返す（バトンは持ち主のところで次の人を待つ）。
3.3 WHEN `policy` が `directed` で持ち主が `pass({ to })` したとき THE SYSTEM SHALL `to` を新しい持ち主にし、状態を `delivered` にする。
3.4 IF 持ち主でない参加者が `pass` したとき THEN THE SYSTEM SHALL 何も変えず、エラー `NOT_HOLDER` を返す。
3.5 WHEN 行列の参加者に `notBefore`（この時刻までは受け取らない）が付いているとき THE SYSTEM SHALL その時刻より前にはその参加者に渡さない。
3.6 IF 持ち主が自分自身に `pass({ to })` したとき THEN THE SYSTEM SHALL 何も変えず、エラー `SELF_PASS` を返す。
3.7 WHEN `policy` が `directed` で持ち主が `to` を付けずに `pass` したとき THE SYSTEM SHALL 3.1 と 3.2 と同じく行列の先頭へ渡す（いなければ `released`）。

## Requirement 4：同時アクセス

**User Story：** 開発者として、何人が同時に来てもバトンが増えたり消えたりしないことを保証したい。

4.1 WHEN 2人以上が同じ `released` のバトンに同時に `claim` したとき THE SYSTEM SHALL ちょうど1人だけを持ち主にし、残りを行列に加える。
4.2 WHEN `pass` と `claim` が同時に起きたとき THE SYSTEM SHALL どちらか一方の順に直列化した結果と同じ状態にする。
4.3 WHEN 保存先が条件付き書き込みの衝突を返したとき THE SYSTEM SHALL 最新の状態を読み直し、上限回数（既定 5 回）まで判断をやり直す。
4.4 IF やり直しの上限に達したとき THEN THE SYSTEM SHALL 状態を変えずにエラー `CONTENDED` を返す。

## Requirement 5：再送

**User Story：** 開発者として、通信が切れて同じ要求を送り直しても、二重に渡らないようにしたい。

5.1 WHEN 同じ `idempotencyKey` の `claim` または `pass` がもう一度届いたとき THE SYSTEM SHALL 最初の結果をそのまま返し、ホップを増やさない。
5.2 IF 同じ `idempotencyKey` で中身の違う要求が届いたとき THEN THE SYSTEM SHALL 何も変えず、エラー `IDEMPOTENCY_MISMATCH` を返す。
5.3 THE SYSTEM SHALL `idempotencyKey` の記録を少なくとも 24 時間保つ。

## Requirement 6：クラッシュ

**User Story：** 開発者として、処理の途中で落ちても、バトンが消えたり2つになったりしないようにしたい。

6.1 IF 保存の確定前に処理が落ちたとき THEN THE SYSTEM SHALL 状態を一切変えていない（行列、ホップ、持ち主のどれも）。
6.2 IF 保存の確定後、応答の前に処理が落ちたとき THEN THE SYSTEM SHALL 同じ `idempotencyKey` での再送に、確定した結果を返す。
6.3 THE SYSTEM SHALL 持ち主の変更、ホップの追加、行列からの削除、`idempotencyKey` の記録を、すべて同時に確定するか、すべて確定しないかのどちらかにする。

## Requirement 7：旅の記録（history）

**User Story：** 参加者として、バトンがどこを通ってきたかをずっと見たい。

7.1 THE SYSTEM SHALL 受け渡しのたびにホップ（`version`、`from`、`to`、`at`、`fromPlace`、`toPlace`、`km`）を追記し、書き換えも削除もしない。
7.2 THE SYSTEM SHALL ホップの `version` を 0 から1ずつ途切れなく増やし、ホップ n の `to` とホップ n+1 の `from` を同じ参加者にする。
7.3 WHEN `history` が呼ばれたとき THE SYSTEM SHALL ホップを `version` の順に返し、合計の距離（km）、持ち主の延べ人数、持ち主の実人数、バトンの年齢を添える。
7.4 THE SYSTEM SHALL 距離を前後の `place` の大圏距離で計算し、どちらかの `place` がないホップは 0 km とする。

## Requirement 8：届いたときの通知（onArrive）

**User Story：** 開発者として、バトンが誰かに届いたときに通知（プッシュ、Slack など）を出したい。

8.1 WHEN 持ち主が変わる操作が確定したとき THE SYSTEM SHALL 登録された `onArrive` ハンドラを、そのホップの `version` を付けて呼ぶ。
8.2 THE SYSTEM SHALL `onArrive` を確定の後にだけ呼び、確定しなかった操作では呼ばない。
8.3 IF `onArrive` ハンドラが失敗したとき THEN THE SYSTEM SHALL バトンの状態を戻さず、失敗を記録し、再試行できるようにする（at-least-once）。
8.4 THE SYSTEM SHALL 同じホップの通知を受け手が見分けられるよう、`tokenId` と `version` の組を重複除けのキーとして渡す。

## Requirement 9：様子を見る（peek）

**User Story：** 待っている参加者として、バトンがあと何人で来るか知りたい。

9.1 WHEN `peek` が呼ばれたとき THE SYSTEM SHALL 状態、持ち主の `place`（市区町村まで）、持ち主になってからの時間、呼んだ参加者の行列での位置（いなければ null）を返す。
9.2 THE SYSTEM SHALL `peek` で何も変えない。

## Requirement 10：保存先の差し替え

**User Story：** 開発者として、テストはメモリ上で、本番は DynamoDB で、同じキットを動かしたい。

10.1 THE SYSTEM SHALL 判断（次の状態を決めること）を保存先から切り離し、保存先には `BatonStore` インターフェースだけで触る。
10.2 THE SYSTEM SHALL メモリ版と DynamoDB 版の `BatonStore` が、同じ契約テスト（Requirement 4〜7 の性質）に通るようにする。
10.3 WHERE 利用者が独自の保存先を作るとき THE SYSTEM SHALL 契約テストを公開し、`runStoreContract(myStore)` で同じ性質を確かめられるようにする。

## Requirement 11：場所とプライバシー

**User Story：** 参加者として、どこから来たかは見せたいが、自分の居場所は知られたくない。

11.1 THE SYSTEM SHALL `place` を `{ city, country, lat, lon }` だけで受け、`lat` と `lon` を小数1桁に丸めてから保存する。
11.2 IF `place` に上の4項目以外が含まれていたとき THEN THE SYSTEM SHALL それを捨ててから保存する。
11.3 THE SYSTEM SHALL IP アドレス、メールアドレス、端末の詳しい情報を保存しない。
11.4 WHERE 参加者が場所を伏せたとき THE SYSTEM SHALL `place` を `country` だけにする。

## Requirement 12：期限

**User Story：** 運営者として、持ち主がいなくなってもバトンが永遠に止まらないようにしたい。

12.1 WHERE `maxHold` が設定されているとき THE SYSTEM SHALL `held` のまま `maxHold` を過ぎ、行列に人がいるバトンを、行列の先頭の参加者が受け取れるようにする（Requirement 2.6）。
12.2 WHERE `deliveryLease` が設定されているとき THE SYSTEM SHALL `delivered` のまま期限を過ぎたバトンを、次に `claim` した参加者が受け取れるようにする（Requirement 2.5）。
12.3 THE SYSTEM SHALL 期限切れの扱いを、タイマーではなく次の `claim` のときに判断する（遅延評価）。期限切れでも持ち主は常に1人いる。

## Requirement 13：試して決まる受け渡し（attempt）

12/3 追加、同日に `pick` から一般化。見本1で「参加者が何かを試し、その中身で渡るかどうかが決まる」受け渡しが要るため。`pick` はその特別な場合として残す。

13.1 WHERE `policy` が `attempt` のとき THE SYSTEM SHALL `claim` の代わりに `attempt(tokenId, { participant, input, expectVersion, idempotencyKey })` を受け付ける。再送の扱いは Requirement 5 と同じ。
13.2 WHEN `attempt` を受けたとき THE SYSTEM SHALL アプリが渡した純粋関数 `rule.attempt(payload, input)` を呼び、`{ handover, payload, effects }` を得る。`handover` が真なら持ち主を `participant` に替えてホップを1つ追加し、偽なら持ち主は替えずに `payload` だけを更新する。
13.3 IF `expectVersion` がいまの `stateVersion` と違うとき THEN THE SYSTEM SHALL 何も書かずに `CONTENDED` を返す（見ていた `payload` が古い）。
13.4 WHEN 持ち主が `arrange(tokenId, { from, payload, idempotencyKey })` を送ったとき THE SYSTEM SHALL 持ち主本人のときだけ `payload` を更新する。持ち主以外なら `NOT_HOLDER`。
13.5 THE SYSTEM SHALL `attempt` と `arrange` にアプリの書き込み（`appWrites`、条件付き）を添えられるようにし、バトンの更新と同じトランザクションで確定させる。`appWrites` は呼び出し側が添えたものと `effects.appWrites` の両方で、`handover` が真でも偽でも同じトランザクションに入れる。
13.6 THE SYSTEM SHALL `rule.attempt` が例外を投げたときは何も書かない。
13.7 WHEN `handover` が偽で `payload` が変わらないとき THE SYSTEM SHALL `stateVersion` を進めない（同時に来た失敗どうしが互いを `CONTENDED` にしないため）。
13.8 IF `appWrites` の条件が外れて確定できなかったとき THEN THE SYSTEM SHALL やり直さず、何も書かずにエラー `APP_REJECTED` を返す（バトンの条件の衝突とは分けて扱う）。
13.9 THE SYSTEM SHALL `effects` の中身をキットでは解釈せず、`appWrites` 以外は結果としてそのまま呼び出し側に返す。
13.10 WHERE `policy` が `pick` のとき THE SYSTEM SHALL `pick(tokenId, { participant, index, expectVersion, idempotencyKey })` を `input = { index }` の `attempt` として扱う。`rule.pick(payload, index)` の `{ handover, payload, drawn }` は、`drawn` を `effects.result` に入れた `attempt` の結果と同じにする。

## 不変条件（PBT で証明する）

| ID | 内容 | 根拠 |
|---|---|---|
| INV-1 | どの時点で読んでも、持ち主はちょうど1人（null にも2人にもならない） | 1.1, 3.2, 4.1, 12.3 |
| INV-2 | 確定したホップの数 = 持ち主が変わった操作の数。再送しても増えない | 5.1, 6.2 |
| INV-3 | ホップの `version` は 0 から途切れず、ホップ n の `to` = ホップ n+1 の `from`。現在の持ち主 = 最後のホップの `to` | 7.2 |
| INV-4 | 確定しなかった操作は何も残さない（行列・ホップ・持ち主・idempotency 記録） | 6.1, 6.3 |
| INV-5 | 同じ参加者は行列に2回入らない。持ち主は行列にいない | 2.7, 3.1 |
| INV-6 | どの操作の並びでも、結果はある直列順で1つずつ実行した結果と同じ（線形化可能） | 4.2 |
| INV-7 | 保存される `place` の緯度経度は小数1桁以下 | 11.1 |
| INV-8 | `attempt`（`pick` を含む）で `handover` が偽のとき持ち主もホップも変わらず、真のときだけちょうど1つ増える。古い `expectVersion` の `attempt` と、`appWrites` の条件が外れた `attempt` は何も変えない（`appWrites` も書かない）。`appWrites` はどちらの結果でもバトンの更新と一緒に確定する | 13.2, 13.3, 13.5, 13.8 |
