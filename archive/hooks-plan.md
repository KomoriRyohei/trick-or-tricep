# フックの計画

フックは「このリポジトリを Kiro で作るとき」に使う。審査の Implementation（Kiro をどう使ったか）でそのまま見せる。
軸は1つ：**不変条件を、保存のたびに機械に確かめさせる**。

## 一覧（`.kiro/hooks/dev.json`）

| 名前 | いつ | 何をする | なぜ |
|---|---|---|---|
| pbt-on-kit-save | `packages/kit/src/**` を保存 | PBT を `numRuns=200` で（10秒以内が目標） | 判断や commit の条件を1行変えただけで二重受け渡しが起きうる。書いた直後に反例を見る |
| invariant-coverage-on-spec-save | キットの requirements.md を保存 | エージェントに、テストのない INV・受け入れ基準を挙げさせ、1つ PBT を足させる | spec と PBT をずらさない。「spec → 性質 → テスト」の流れを動画で見せられる |
| privacy-guard-on-app-save | `apps/` `services/` の ts/tsx を保存 | `navigator.geolocation` や IP の取得を grep で検出して失敗させる | privacy.md を人の注意力に頼らず守る |
| voice-check-on-copy-save | `apps/noppera/src/copy/**` を保存 | エージェントが voice.md と照らして、まずい表現と ja/en のずれを挙げる（書き換えはしない） | 「怖いけど脅さない」の線を毎回確かめる |
| deep-pbt-after-task | タスク終了後 | PBT を `numRuns=2000`、故障注入あり | 保存時は速さ優先、タスクの区切りで深く |
| readme-api-table-after-task | タスク終了後 | `scripts/api-table.ts` が `packages/kit/src/index.ts` の JSDoc から README の `api-table` の間を作り直す | README の API 表を手で書かない。キットの見た目が常に実装と一致する |

`readme-api-table-after-task` はエージェントでなくコマンドにした。同じ入力から毎回同じ表が出る方が、レビューで差分を見やすい。

## 用意するもの（タスク0）

- `packages/kit/package.json` に `"test:pbt": "vitest run test/props"`。`numRuns` は環境変数 `PBT_RUNS`（既定 200）から読む
- `scripts/api-table.ts`：TypeScript コンパイラ API で `index.ts` の export と JSDoc の1行目を読み、`<!-- api-table:start -->` と `<!-- api-table:end -->` の間を差し替える

## 確かめていない点（タスク0で Kiro に読ませて確かめる）

- **trigger の名前**：`FileSave` と `PostTaskExecution` は、ドキュメントの「File Save」「Post Task Execution」を PascalCase にした推測。正しい綴りは未確認
- **ファイル形式そのもの**：`{"version":"v1","hooks":[...]}` は指定された形に合わせた。ただ、これまでの Kiro IDE はフックを `.kiro/hooks/<名前>.kiro.hook` に1つずつ置き、`when.type`（`fileEdited` など）と `then.type`（`askAgent` / `runCommand`）で書く形だった（自分の知識の範囲。新しい版で変わっている可能性がある）。dev.json が読まれなければ、同じ6本をその形で書き直す
- **`matcher` というキー名**と、`{apps,services}/**/*.{ts,tsx}` のような波かっこの glob が使えるか。使えなければ `apps/**/*.tsx` などに分けて2本にする
- **`action.type`** の値（`command` / `agent`）と、`timeout` の単位（秒と仮定）
- **コマンドが失敗したとき**の扱い（エージェントに結果が返るのか、表示だけか）。privacy-guard は失敗が目に入ることが前提
- **PreToolUse** は今回使わない。使うなら「エージェントが `packages/kit/src/store/dynamodb.ts` の ConditionExpression を消す編集を止める」が候補だが、入力の形が未確認なので入れていない
- **Kiro の PBT 機能**が requirements.md の EARS から性質を拾う流れを、手書きの fast-check とどう併用するか（拾えたら動画で見せる。拾えなければ手書きだけ）
