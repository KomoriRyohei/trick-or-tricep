# 動画の絵コンテ（目標 2:50、上限 3:00）

- ナレーションは英語（審査員向け）。画面の日本語には英語の字幕を付ける
- 音楽は著作権フリーのものだけ。効果音は控えめ（紙がこすれる音、風）
- 映すのは本物の画面と本物の記録だけ。時間を縮めた場面は画面にそう書く
- キャラクター、おばけのマスコットは出さない。のっぺらぼうは顔の無い紙の仮面。浮かぶパーツは持ち主本人の顔の動き
- 色は夜の黒と紙の仮面。赤は奪った瞬間と負けの印だけ

| # | 時間 | 画面 | ナレーション（English） | メモ（日本語） |
|---|---|---|---|---|
| 1 | 0:00–0:08 | 真っ黒 → スマホに、顔の無い卵形の仮面。知らない人の顔のパーツだけが浮かび、頬をふくらませて寄り目のまま揺れている。上に「この顔を真似て、のっぺらぼうを奪え」、下に「リスボンの寝癖の人・追い返した人 23・183代目」 | “There is exactly one Noppera in the world. It wears the face of the last person who copied it. Right now — a stranger in Lisbon.” | 最初の5秒で「知らない人の本物の変顔がお題」と分からせる。顔は種まきで友人が本番で置いた本物 |
| 2 | 0:08–0:28 | 「真似る」→「力を抜いて」1秒 → 5秒の勝負。左にお題の仮面、右に自分の仮面、下の一致度が 41 → 67 → 78 と動く。1回目は 78 で「眉はいい、口がずれてる」。2回目、頬をふくらませ直して 84 → 赤いフラッシュ、端末が震え、のっぺらぼうのパーツが溶けてまっさらになる | “Copy the face. Your camera turns it into twelve numbers — never video — and a live score. Seventy-eight: close, the mouth is off. Try again. Eighty-four. You stole it.” | 2つの仮面が並んで動き、点が上がる所が見どころ。手元の実写の顔は別のカメラで撮る（アプリの映像ではない）。「数字だけ」を字幕でも1行 |
| 3 | 0:28–0:42 | 「自分の顔を決める」→「変顔を1.5秒保って」。まず軽く口をとがらせる →「それは真顔です」。やり直して、片眉を上げ、口を横に引き、首をかしげる → 仮面に自分のパーツが浮かぶ →「これで送り出す」 | “Now it wears your face. Make it hard to copy. Too subtle, and it tells you: ‘That’s just your face.’” | 少し笑える所。実写の顔と画面の仮面を並べて見せる |
| 4 | 0:42–0:58 | 画面に「デモのため早送り」。通知が続けて届く：「ナイロビの猫舌の人：一致度62、追い返した」「パリの傘を忘れた人：一致度71、追い返した」…。追い返した人数が 1 → 9 と増える。知らない人の失敗は数字と仮面でだけ見える | “Strangers come to copy you. Three tries each. Everyone who fails is a point for you.” | 早送りは `demo-*` の別トークン。本番のトークンに偽の挑戦は入れない。字幕で「Fast-forwarded for the demo」 |
| 5 | 0:58–1:12 | 「ソウルの二度寝した人に顔を奪われました（一致度86）。追い返した人 9」。赤い負けの印。歴代の持ち主の表に自分の行が入る（都市の誰か・追い返した人数・期間・奪った人の一致度）→「もう一度奪いに行く」でお題がソウルの人の顔に替わる | “Until someone nails it. Your reign goes into the table: where you were, how many you turned away, the score that beat you. Your face numbers are deleted.” | 「顔の数字は消える」を字幕でも1行。表に顔は残らない |
| 6 | 1:12–1:22 | 画面が引いて、何代目か、旅した距離、通った都市。続けて黒背景に一文 | “But this isn’t a game. It’s a kit — for passing one thing that exists only once. Never duplicated. Never lost.” | ここが種明かし。文字は1行だけ |
| 7 | 1:22–1:36 | コード：`createBatonKit` / `claim` / `pass` / `attempt` / `onArrive` / `history`。`store: memoryStore()` が `dynamoStore()` に切り替わる。のっぺらぼうの決まりは `rule.attempt(payload, input) → { handover, payload, effects }` の純粋関数1つ | “Six calls. Swap the storage — memory for tests, DynamoDB for production. The whole game is one pure function: given an attempt, hand over or not.” | README の API 表と同じ並び。キットに顔の言葉がないことを字幕で一言 |
| 8 | 1:36–1:50 | Kiro の画面：`requirements.md` の EARS（4.1 “WHEN two or more claims race… THE SYSTEM SHALL let exactly one succeed”）と不変条件の表 INV-1〜8 | “The promise is written as a Kiro spec. Exactly one holder, always. Every handoff happens exactly once — through concurrent arrivals, retries, and crashes.” | INV-1 と INV-8 をハイライト |
| 9 | 1:50–2:08 | ファイルを保存 → フック `pbt-on-kit-save` が走る → fast-check が 200 通りの同時実行・再送・クラッシュを試して緑。同時に2人が80点を出す性質も緑（奪えるのは1人、もう1人は CONTENDED）。次に version の条件を1行消して保存 → 赤。縮小された反例「2 attempts, same instant → 2 holders」 | “On every save, a hook runs property-based tests: random interleavings, retries, injected crashes. Two people beat the score at the same instant — exactly one wins. Remove one condition, and it finds the double steal in under a second.” | 反例は本物（tasks.md 3 で録画）。秒数は実測に合わせて言い換える |
| 10 | 2:08–2:26 | ターミナル2分割。同じ瞬間に `baton take deploy:web` → 左 `received`、右 `queued (1)`。左が `baton pass deploy:web @aya`。GitHub Actions のログ「baton held — deploying」 | “Same kit, no Halloween. Deploy Baton: one deploy right per team. Two CI jobs race — exactly one wins. Pass it by name when you’re done.” | 名前は仮のもの。キットのコードを変えていないことを字幕で一言 |
| 11 | 2:26–2:38 | Kiro のフック一覧。`face-guard-on-app-save` が、画面のコードに足した `toDataURL` を保存の瞬間に止める → 消して保存 → 通る | “Hooks guard the privacy promise too. Try to save a single camera frame in the app — the hook stops the save.” | わざと1行足して止まる様子を本物で撮る。足した行は消してから先へ進む |
| 12 | 2:38–2:50 | のっぺらぼうに戻る。いまの持ち主の顔が揺れている。本物の何代目と追い返した人数。リポジトリ URL と “Fork the kit. Pass one thing.” | “The Noppera is still out there, wearing a stranger’s face. Open the link — copy it if you can. One Baton Kit: fork it, and pass one thing.” | 終わり。URL は3秒以上見せる |

## 撮影メモ

- 先に撮る：#9（反例、tasks.md 3 のとき）、#10（Deploy Baton、tasks.md 10 のとき）、#11（フックで止まる所）
- 実機：iPhone 2台（真似る側と奪われる側）、PC 1台。#2 と #3 の実写の顔用にカメラ1台（顔を映すのは撮影に同意した自分たちだけ）
- お題の顔は種まきで同意を取った友人のもの。映すのは仮面の上の数字の動きだけで、友人の実写は使わない
- #4 の早送りは `demo-*` トークンで撮り、画面に「デモのため早送り」を出したまま撮る
- 字幕は英語だけ。日本語の画面文字は字幕で訳す
- 各カットの尺を守る。2:50 を超えたら #11 と #7 から削る
