---
inclusion: always
---
# 不変条件（exactly-one / exactly-once）

このリポジトリで一番大事な約束。どのファイルを書いていても、これを破る変更をしてはいけない。
詳しくは `.kiro/specs/one-baton-kit/requirements.md` の INV-1〜7。

1. **持ち主は常にちょうど1人**。`holder` を null にする、または2人目を作るコードを書かない。誰も受け取りに来ないときも、持ち主は手放した人のまま（`released`）
2. **受け渡しは1回の条件付き書き込み**。持ち主の変更・ホップの追加・行列から外す・idempotency の記録は、同じ1回の commit に入れる。2回に分けない
3. **条件は version**。commit は「読んだときの version のまま」を条件にする。条件を外す、`if (read) then write` の2段にする、ロックをアプリで持つ、はすべて禁止
4. **再送は同じ結果**。同じ `idempotencyKey` には最初の結果を返す。ホップは増やさない
5. **確定してから知らせる**。onArrive や画面の演出（地図を飛ぶ等）は commit が `ok` を返した後だけ。通知は at-least-once で、受け手は `tokenId + version` で重複を除く
6. **記録は追記だけ**。ホップを書き換えない、消さない。version は 0 から途切れない
7. **期限切れはタイマーで動かさない**。次の claim のときに判断する（持ち主が null になる瞬間を作らない）

変更の手順：
- `decide.ts` や `store/*` を変えたら、PBT（`pnpm --filter @one-baton/kit test:pbt`）を回してから次へ進む
- PBT が反例を出したら、反例の手順をそのまま例ベースのテストに残してから直す
- 不変条件そのものを変えたいときは、コードより先に requirements.md を変え、本人に確認する
