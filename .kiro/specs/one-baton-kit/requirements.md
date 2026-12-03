# Requirements Document

## Introduction

One Baton Kit は、世界に1つしかないもの（以下「バトン」）を、人から人へ渡すためのキット。
キットが守る約束は2つだけ：**いつ見ても持ち主はちょうど1人**、**1回の受け渡しはちょうど1回だけ起きる**。
同時アクセス、同じ要求の再送、処理の途中のクラッシュがあっても、この2つは破れない。

正確な言い方：**状態の遷移は exactly-once、届いた知らせ（onArrive）は at-least-once**。知らせは `tokenId + version` で重複を除ける。

この文書は実装（`packages/kit`）と一致させてある。まだ作っていないものは tasks.md で未完了にしている。

## Glossary

- **Kit**：このキット（`createBatonKit` が返すもの）
- **バトン（token）**：渡されるもの。`tokenId` で1つに決まる
- **参加者（participant）**：ブラウザや CLI ごとのランダム ID。本名やメールではない
- **持ち主（holder）**：いまバトンを持っている参加者。常に1人
- **状態（status）**：`held`（持ち主が受け取り済み）／`released`（持ち主が手放したが、次の人はまだいない。持ち主は手放した人のまま）／`delivered`（次の人に割り当てたが、本人はまだ見ていない）
- **ホップ（hop）**：1回の受け渡しの記録。追記だけ
- **version**：ホップの数。持ち主が替わるたびに1増える
- **rev**：バトンへの書き込みのたびに1増える数。書き込みの条件はこれ（持ち主が替わらない書き込みでも増える）
- **行列（queue）**：バトンを待っている参加者の並び
- **渡し方（policy）**：`queue`（行列の先頭へ）／`directed`（名前を指した相手へ）／`pick`（参加者が試し、アプリの決まりが渡るかどうかを決める）
- **決まり（rule）**：`policy: "pick"` のときにアプリが渡す純粋関数 `rule.pick(payload, index, ctx)`
- **アプリの記録（app record）**：キットと同じ保存先に置く、アプリのキーと値。`rev` を持つ
- **appWrites**：アプリの記録への条件付きの書き込み。バトンの更新と同じトランザクションで確定する

## Requirements

### Requirement 1: バトンを作る

**User Story:** 開発者として、世界に1つのバトンを作りたい。最初から持ち主が1人いる状態で始めたいから。

#### Acceptance Criteria

1. WHEN `createToken` が新しい `tokenId` で呼ばれたとき THE Kit SHALL 持ち主を `firstHolder` の1人、`version` を 0、`rev` を 0、状態を `held` としてバトンを作り、`version` 0 のホップ（genesis）を記録する。
2. IF 同じ `tokenId` のバトンがすでにあるとき THEN THE Kit SHALL 何も変えず、既存のバトンを返す。
3. WHEN 同じ `tokenId` で `createToken` が同時に複数呼ばれたとき THE Kit SHALL バトンをちょうど1つだけ作る。
4. IF `tokenId` か `firstHolder` が空でない文字列でないとき THEN THE Kit SHALL 何も作らずに例外を投げる。

### Requirement 2: 受け取る・並ぶ（claim）

**User Story:** 参加者として、バトンが空いていれば受け取り、空いていなければ並びたい。

#### Acceptance Criteria

1. WHEN 状態が `released` のバトンに `claim` したとき THE Kit SHALL 呼んだ参加者を新しい持ち主にし、状態を `held` にし、ホップを1つ記録し、結果 `received` を返す。
2. WHEN 状態が `held` で保持期限（`maxHold`）が切れていないバトンに、持ち主でない参加者が `claim` したとき THE Kit SHALL その参加者を行列の最後に加え、結果 `queued` と行列での位置を返す。
3. WHEN 状態が `delivered` で、割り当てられた本人が `claim` したとき THE Kit SHALL 状態を `held` にし、ホップは増やさず、結果 `received`（`hop: null`）を返す（受け取りの確認）。保持期限はこの時刻から数える。
4. WHEN 状態が `delivered` でない持ち主本人が `claim` したとき THE Kit SHALL 何も変えず、結果 `already-holding` を返す。
5. WHEN 状態が `delivered` で受け取り期限（`deliveryLease`）が切れたバトンに、別の参加者が `claim` したとき THE Kit SHALL その参加者を新しい持ち主にし、ホップを1つ記録する。
6. WHEN 状態が `held` で `maxHold` が切れ、行列の先頭の受け取れる参加者が `claim` したとき THE Kit SHALL その参加者に渡し、行列から外す。先頭でない参加者には渡さない。
7. IF すでに行列にいる参加者がもう一度 `claim` したとき THEN THE Kit SHALL 行列に二重に入れず、現在の位置を返す。
8. WHERE `policy` が `pick` のとき THE Kit SHALL `claim` と `pass` を受け付けず、エラー `WRONG_POLICY` を返す。

### Requirement 3: 渡す（pass）

**User Story:** 持ち主として、バトンを次の人に渡したい。誰もいなければ、来るまで持っていたい。

#### Acceptance Criteria

1. WHEN 持ち主が相手を指さずに `pass` し、行列に受け取れる参加者がいるとき THE Kit SHALL 行列の先頭の受け取れる参加者を新しい持ち主にし、状態を `delivered` にし、その参加者を行列から外し、ホップを記録することを、1回の不可分な操作で行う。
2. WHEN 持ち主が `pass` し、受け取れる参加者がいないとき THE Kit SHALL 持ち主を変えずに状態を `released` にし、結果 `waiting` を返す（バトンは持ち主のところで次の人を待つ）。
3. WHEN `policy` が `directed` で持ち主が `pass({ to })` したとき THE Kit SHALL `to` を新しい持ち主にし、状態を `delivered` にする。`to` が行列にいれば行列から外す。
4. IF 持ち主でない参加者が `pass` したとき THEN THE Kit SHALL 何も変えず、エラー `NOT_HOLDER` を返す。
5. WHEN 参加者に `notBefore`（この時刻までは受け取らない）が付いているとき THE Kit SHALL その時刻より前にはその参加者に渡さない。行列からの受け渡し、`released` への `claim`、期限切れの `claim`、名指しの `pass`（エラー `NOT_BEFORE`）のどの道でも同じ。
6. IF 持ち主が自分自身に `pass({ to })` したとき THEN THE Kit SHALL 何も変えず、エラー `SELF_PASS` を返す。
7. IF `policy` が `directed` でないのに `pass({ to })` が届いたとき THEN THE Kit SHALL 何も変えず、エラー `WRONG_POLICY` を返す。

### Requirement 4: 同時アクセス

**User Story:** 開発者として、何人が同時に来てもバトンが増えたり消えたりしないことを保証したい。

#### Acceptance Criteria

1. WHEN 2人以上が同じ `released` のバトンに同時に `claim` したとき THE Kit SHALL ちょうど1人だけを持ち主にし、残りを行列に加える。
2. WHEN 複数の操作が同時に起きたとき THE Kit SHALL どれかの順に1つずつ実行した結果と同じ状態と同じ結果にする。
3. WHEN 保存先が条件付き書き込みの衝突を返したとき THE Kit SHALL 最新の状態を読み直し、上限回数（既定 5 回）まで判断をやり直す。
4. IF やり直しの上限に達したとき THEN THE Kit SHALL 状態を変えずにエラー `CONTENDED` を返す。

### Requirement 5: 再送

**User Story:** 開発者として、通信が切れて同じ要求を送り直しても、二重に渡らないようにしたい。

#### Acceptance Criteria

1. WHEN 受け付けた要求と同じ `idempotencyKey` の同じ要求がもう一度届いたとき THE Kit SHALL 最初の結果をそのまま返し、ホップを増やさない。何も変えなかった成功（`already-holding`、並び済みの `queued`、すでに `released` の `waiting`）も同じ。
2. IF 受け付けた要求と同じ `idempotencyKey` で中身の違う要求が届いたとき THEN THE Kit SHALL 何も変えず、エラー `IDEMPOTENCY_MISMATCH` を返す。
3. THE Kit SHALL `idempotencyKey` の記録を少なくとも 24 時間保つ（DynamoDB 版は TTL 48 時間。メモリ版は消さない）。
4. THE Kit SHALL エラーで断った要求を記録しない（何も残さない）。同じキーで後から送り直された要求は、その時点の状態で判断し直す。
5. THE Kit SHALL 要求が同じかどうかを、場所（`place`）を除いた中身で比べる（回線が変わって再送しても同じ要求として扱う）。
6. WHEN 同じ要求が同時に複数届いたとき THE Kit SHALL すべてに同じ結果を返し、ホップは多くても1つしか増やさない。

### Requirement 6: クラッシュ

**User Story:** 開発者として、処理の途中で落ちても、バトンが消えたり2つになったりしないようにしたい。

#### Acceptance Criteria

1. IF 保存の確定前に処理が落ちたとき THEN THE Kit SHALL 状態を一切変えていない（行列、ホップ、持ち主、`idempotencyKey` の記録、アプリの記録のどれも）。
2. IF 保存の確定後、応答の前に処理が落ちたとき THEN THE Kit SHALL 同じ `idempotencyKey` での再送に、確定した結果を返す。
3. THE Kit SHALL 持ち主の変更、ホップの追加、行列の出入り、`idempotencyKey` の記録、アプリの書き込み、未通知の印を、すべて同時に確定するか、すべて確定しないかのどちらかにする。

### Requirement 7: 旅の記録（history）

**User Story:** 参加者として、バトンがどこを通ってきたかをずっと見たい。

#### Acceptance Criteria

1. THE Kit SHALL 受け渡しのたびにホップ（`version`、`from`、`to`、`at`、`fromPlace`、`toPlace`、`km`）を追記し、書き換えも削除もしない。
2. THE Kit SHALL ホップの `version` を 0 から1ずつ途切れなく増やし、ホップ n の `to` とホップ n+1 の `from` を同じ参加者にする。
3. WHEN `history` が呼ばれたとき THE Kit SHALL ホップを `version` の順に返し、合計の距離（km）、持ち主の延べ人数、持ち主の実人数、バトンの年齢を添える。
4. THE Kit SHALL 距離を前後の `place` の大圏距離で計算し、どちらかに緯度経度がないホップは 0 km とする。

### Requirement 8: 届いたときの知らせ（onArrive）

**User Story:** 開発者として、バトンが誰かに届いたときに通知（プッシュ、Slack など）を出したい。

#### Acceptance Criteria

1. WHEN 持ち主が変わる操作が確定したとき THE Kit SHALL 登録された `onArrive` ハンドラを、そのホップの `version` を付けて、操作が返る前に呼ぶ。
2. THE Kit SHALL `onArrive` を確定の後にだけ呼び、確定しなかった操作では呼ばない。
3. IF `onArrive` ハンドラが失敗したとき THEN THE Kit SHALL バトンの状態を戻さず、未通知の印を残し、次に確定した操作・再送・`flushNotices` のときにもう一度呼ぶ（at-least-once）。
4. THE Kit SHALL 同じホップの知らせを受け手が見分けられるよう、`tokenId` と `version` の組を渡す。
5. WHEN 確定後に落ちた要求が再送されたとき THE Kit SHALL 記録した結果を返す前に、まだ出していない知らせを出す。

### Requirement 9: 様子を見る（peek）

**User Story:** 待っている参加者として、バトンがあと何人で来るか知りたい。

#### Acceptance Criteria

1. WHEN `peek` が呼ばれたとき THE Kit SHALL 状態、`version`、`rev`、持ち主の `place`、持ち主になってからの時間、呼んだ参加者の行列での位置（いなければ null）、行列の長さ、呼んだ参加者が持ち主かどうか、`payload` を返す。
2. THE Kit SHALL `peek` で何も変えない。

### Requirement 10: 保存先の差し替え

**User Story:** 開発者として、テストはメモリ上で、本番は DynamoDB で、同じキットを動かしたい。

#### Acceptance Criteria

1. THE Kit SHALL 判断（次の状態を決めること）を保存先から切り離し、保存先には `BatonStore` インターフェースだけで触る。
2. THE Kit SHALL メモリ版と DynamoDB 版の `BatonStore` が、同じ契約テスト（INV-1〜8 の性質）に通るようにする。
3. WHERE 利用者が独自の保存先を作るとき THE Kit SHALL 契約テストを公開し、`runStoreContract(name, makeStore)` で同じ性質を確かめられるようにする。

### Requirement 11: 場所とプライバシー

**User Story:** 参加者として、どこから来たかは見せたいが、自分の居場所は知られたくない。

#### Acceptance Criteria

1. THE Kit SHALL `place` を `{ country, city, lat, lon }` だけで受け、`lat` と `lon` を小数1桁に丸めてから保存する。
2. IF `place` に上の4項目以外が含まれていたとき THEN THE Kit SHALL それを捨ててから保存する。
3. THE Kit SHALL IP アドレス、メールアドレス、端末の詳しい情報を保存しない。
4. WHERE `place` に `country` しか無いとき THE Kit SHALL `country` だけを保存する。`country` が無い `place` は保存しない（null）。

### Requirement 12: 期限

**User Story:** 運営者として、持ち主がいなくなってもバトンが永遠に止まらないようにしたい。

#### Acceptance Criteria

1. WHERE `maxHold` が設定されているとき THE Kit SHALL `held` のまま `maxHold` を過ぎ、行列に人がいるバトンを、行列の先頭の参加者が受け取れるようにする（Requirement 2.6）。
2. WHERE `deliveryLease` が設定されているとき THE Kit SHALL `delivered` のまま期限を過ぎたバトンを、次に `claim` した参加者が受け取れるようにする（Requirement 2.5）。
3. THE Kit SHALL 期限切れの扱いを、タイマーではなく次の `claim` のときに判断する（遅延評価）。期限切れでも持ち主は常に1人いる。

### Requirement 13: 試して決まる受け渡し（pick）

**User Story:** 開発者として、「参加者が何かを試し、その結果で渡るかどうかが決まる」受け渡しを、渡す・渡さないの両方の書き込みごと1回で確定させたい。

#### Acceptance Criteria

1. WHERE `policy` が `pick` のとき THE Kit SHALL `pick(tokenId, { participant, index, expectVersion, idempotencyKey, appReads })` を受け付ける。
2. WHEN `pick` を受けたとき THE Kit SHALL アプリが渡した純粋関数 `rule.pick(payload, index, ctx)` を判断の中で呼び、`{ handover, payload, drawn, appWrites }` を得る。`ctx` は参加者、時刻、`appReads` で読んだアプリの記録。`handover` が真なら持ち主を `participant` に替えてホップを1つ追加し（状態は `held`）、偽なら持ち主は替えずに `payload` だけを更新する。
3. IF `expectVersion` がいまの `rev` と違うとき THEN THE Kit SHALL 何も書かずに `CONTENDED` を返す（見ていた `payload` が古い）。
4. WHEN 持ち主が `arrange(tokenId, { from, payload, idempotencyKey, appWrites })` を送ったとき THE Kit SHALL 持ち主本人のときだけ `payload` を更新する。持ち主以外なら `NOT_HOLDER`。
5. THE Kit SHALL `pick` と `arrange` の `appWrites` を、`handover` が真でも偽でも、バトンの更新と同じトランザクションで確定させる。決まりが読んだだけで書かなかったアプリの記録も、読んだときのままであることを確定の条件に入れる。
6. IF `rule.pick` が例外を投げたとき THEN THE Kit SHALL 何も書かずにエラー `RULE_REJECTED` を返す。
7. IF 持ち主本人が `pick` したとき THEN THE Kit SHALL 何も書かずにエラー `SELF_PASS` を返す。
8. THE Kit SHALL アプリの記録を消しても、その `rev` を巻き戻さない（消して作り直した記録に、古い `rev` を持った書き手が書けない）。

注：決まりに参加者ごとの入力（例：真似た顔の数字）が要るアプリは、要求ごとにその入力を持った `rule` でキットを作る（見本1ののっぺらぼう）。入力をそのまま受ける `attempt` への一般化は、見本2で必要になったときに行う。

### Requirement 14: 入力の検証

**User Story:** 開発者として、壊れた要求（`to: null` など）でバトンの持ち主が空になることを防ぎたい。

#### Acceptance Criteria

1. IF `claim`・`pass`・`pick`・`arrange` の参加者 ID（`participant`、`from`、`to`）か `idempotencyKey` が空でない文字列でないとき THEN THE Kit SHALL 何も書かずにエラー `INVALID_INPUT` を返す。
2. IF バトンが無い `tokenId` に操作が届いたとき THEN THE Kit SHALL エラー `NO_TOKEN` を返す。

## 不変条件（PBT で確かめる）

| ID | 内容 | 根拠 |
|---|---|---|
| INV-1 | どの時点で読んでも、持ち主はちょうど1人（null にも2人にもならない） | 1.1, 3.2, 4.1, 12.3, 14.1 |
| INV-2 | 確定したホップの数 = 持ち主が変わった操作の数。再送しても増えない | 5.1, 5.6, 6.2 |
| INV-3 | ホップの `version` は 0 から途切れず、ホップ n の `to` = ホップ n+1 の `from`。現在の持ち主 = 最後のホップの `to` | 7.2 |
| INV-4 | 確定しなかった操作は何も残さない（行列・ホップ・持ち主・idempotency の記録・アプリの記録） | 6.1, 6.3 |
| INV-5 | 同じ参加者は行列に2回入らない。持ち主は行列にいない | 2.7, 3.1 |
| INV-6 | どの操作の並びでも、結果はある直列順で1つずつ実行した結果と同じ（線形化可能） | 4.2 |
| INV-7 | 保存される `place` は4項目だけで、緯度経度は小数1桁 | 11.1, 11.2 |
| INV-8 | `pick` で `handover` が偽のとき持ち主もホップも変わらず、真のときだけちょうど1つ増える。古い `expectVersion` の `pick` と、決まりが断った `pick` は何も変えない。`appWrites` はどちらの結果でもバトンの更新と一緒に確定する | 13.2, 13.3, 13.5, 13.6 |
