# 動画の絵コンテ（目標 2:50、上限 3:00）

- ナレーションは英語（審査員向け）。画面の日本語には英語の字幕を付ける
- 音楽は著作権フリーのものだけ。効果音は控えめ（紙がこすれる音、風）
- 映すのは本物の画面と本物の記録だけ。時間を縮めた場面は画面にそう書く
- キャラクター、おばけのマスコットは出さない。呪いは筆で書いた「呪」の一文字。仮面は録った本人の顔の動き

| # | 時間 | 画面 | ナレーション（English） | メモ（日本語） |
|---|---|---|---|---|
| 1 | 0:00–0:08 | 真っ黒 → スマホに、知らない誰かの裏向きの手札が扇形に出る。横に青白い仮面の顔。指が札の上をなぞると、札ごとに仮面がまばたきし、視線が動く。上に「世界に1枚のババ・183人目の持ち主は大阪」 | “A stranger in Osaka left you their hand — and their face. Put your finger on a card, and you see how they looked when someone pointed at it.” | 最初の5秒で「知らない誰かの顔が、札に反応する」と分からせる。仮面は種まきで録った本物の顔 |
| 2 | 0:08–0:20 | 左から2枚目に指を乗せる → 仮面の口元がニヤッとして、すぐ結ぶ。ほかの札は無表情。ニヤッの札を避けていちばん右を引く → ためて、めくる → ペア。2枚が並んで消える | “A smirk on the second card. Avoid it. Pairs drop. Empty your hand and you’re out.” | ニヤッの一瞬が見どころ。音は紙の音だけ |
| 3 | 0:20–0:35 | 次の人の手札。どの札も無表情、1枚だけ仮面が目をそらす。その札を避けて真ん中を引く → 黒地に赤い「呪」。「この人は嘘つきでした。ババでは無表情、別の札でわざと顔を作っていました」→ 画面が赤く光り、スマホが震える。「あなたは呪われました」 | “But faces lie. That one was a bluffer — and now you’re cursed.” | 少し笑える所。振動の瞬間は手元の実写で |
| 4 | 0:35–0:52 | 呪われた画面：自分の手札が表向き。ババを右端へ動かす → 「顔を仕込む」。画面の指マークが札を1枚ずつ指す（1枚2秒）。左から2枚目の安全な ♣4 でわざとニヤッとする。ババでは無表情。実写の顔と画面の仮面を並べて見せる → 「顔を仕込みました」→「罠を仕掛ける」 | “Your turn. Arrange your hand. Then your phone records how your face reacts to each card — and you can lie. Only a few numbers are kept. No video ever leaves your phone.” | 駆け引きがこのゲームの核。「映像は保存しない・数字だけ」を字幕でも1行。実写の顔は別のカメラで撮る（アプリの映像ではない） |
| 5 | 0:52–1:08 | ロック画面に通知が続けて届く：「ソウルの猫舌の人が真ん中を引きました。♥7でした。顔からは何も読めなかったようです」→「パリの寝癖の人がいちばん右を引きました。ババです。あなたの顔を見て左から2枚目を避けました。呪いが移りました」 | “Strangers come to read you. Later you find out — who fell for your fake smirk.” | 待ち時間を縮めた場合は「デモのため短縮」と画面に出す |
| 6 | 1:08–1:20 | 呪いが解けた画面 → 今度はパリの人の手札から引く（追いかける）。仮面はパリの人の顔に替わる → 最後のペアで「上がり」 | “And the joker keeps travelling. You chase it — read one more face — and get out.” | 1局が数十秒で終わることを見せる |
| 7 | 1:20–1:32 | 画面が引いて、旅の記録 `/log`：通った都市、合計距離、人数。続けて黒背景に一文 | “But this isn’t a game. It’s a kit — for passing one thing that exists only once. Never duplicated. Never lost.” | ここが種明かし。文字は1行だけ |
| 8 | 1:32–1:45 | コード：`createBatonKit` / `claim` / `pass` / `onArrive` / `history` の6行。`store: memoryStore()` が `dynamoStore()` に切り替わる | “Six calls. Swap the storage — memory for tests, DynamoDB for production.” | README の API 表と同じ並び |
| 9 | 1:45–2:00 | Kiro の画面：`requirements.md` の EARS（4.1 “WHEN two or more claims race… THE SYSTEM SHALL let exactly one succeed”）と不変条件の表 INV-1〜7 | “The promise is written as a Kiro spec. Exactly one holder, always. Every handoff happens exactly once — through concurrent arrivals, retries, and crashes.” | INV-1 をハイライト |
| 10 | 2:00–2:18 | ファイルを保存 → フック `pbt-on-kit-save` が走る → fast-check が 200 通りの同時実行・再送・クラッシュを試して緑。次に version の条件を1行消して保存 → 赤。縮小された反例「2 claims, same instant → 2 holders」 | “On every save, a hook runs property-based tests: random interleavings, retries, injected crashes. Remove one condition — and it finds the double handoff in under a second.” | 反例は本物（tasks.md 3 で録画）。秒数は実測に合わせて言い換える |
| 11 | 2:18–2:38 | ターミナル2分割。同じ瞬間に `baton take deploy:web` → 左 `received`、右 `queued (1)`。左が `baton pass deploy:web @aya`。GitHub Actions のログ「baton held — deploying」 | “Same kit, no Halloween. Deploy Baton: one deploy right per team. Two CI jobs race — exactly one wins. Pass it by name when you’re done.” | 名前は仮のもの。キットのコードを変えていないことを字幕で一言 |
| 12 | 2:38–2:50 | 世界地図に戻る。本物の旅の記録の数字。リポジトリ URL と “Fork the kit. Pass one thing.” 下に小さく「この呪いには何の力もありません。たぶん。」 | “The curse is still traveling. Open the link — it might be your turn. One Baton Kit: fork it, and pass one thing.” | 終わり。URL は3秒以上見せる |

## 撮影メモ

- 先に撮る：#10（反例、tasks.md 3 のとき）、#11（Deploy Baton、tasks.md 10 のとき）
- 実機：スマホ2台（引く側と罠を仕掛ける側）、PC 1台。#4 の実写の顔用にカメラ1台（顔を映すのは撮影に同意した自分たちだけ）
- 字幕は英語だけ。日本語の画面文字は字幕で訳す
- 各カットの尺を守る。2:50 を超えたら #6 と #8 から削る
