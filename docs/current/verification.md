# 旧版 Ninjutsu2 の調査方法と検証記録

[影分身のドキュメント一覧](../README.md) ｜ [旧版の構成](README.md) ｜ [通信仕様](protocol.md) ｜ [問題一覧](findings.md)

[P0 比較環境](../P0.md) では，以下の調査のうち通信例と一部の障害を自動試験化した．遅延購読，別相手との同時接続，解除例外の追加試験も含め，`ninjutsu` のルートで `npm test` を実行できる．

## 調査範囲

- 対象コミットは `8be35133c8da162b84dd8341180b3b80a2ed9683`．入口 HTML のコメントを除き，読込順にローカル JS を抽出した．関連画面，CSS，README，起動 BAT，ボタン定義 2 ファイルと，補助 ZIP の構成・説明を照合した．
- Node.js v26.13.1 の `node:vm` でローカル JS 17 本を同じグローバル環境に読み込んだ．HTML 内のスクリプトは構文を確認した．DOM，メディア，SkyWay，音声，タイマー，WebSocket などは試験に必要な範囲で代替し，対象関数を呼び出した．実際の HTML 読み込み，描画と外部ライブラリの挙動は再現していない．
- SkyWay の購読結果は [LocalRoomMember.subscribe](https://javascript-sdk.api-reference.skyway.ntt.com/room/interfaces/LocalRoomMember.html#subscribe) と [RoomSubscription](https://javascript-sdk.api-reference.skyway.ntt.com/room/interfaces/RoomSubscription.html) の公開仕様に合わせた．配信されている SDK はバージョン未固定で，実サイトで使われた版は未確認．
- 公開サイト，実ルーム，実 WebSocket，カメラ・マイク，ロボットに接続していない．BAT や JAR も実行していない．以下の件数は模擬オブジェクトへの呼び出し，または JavaScript 上の値．実際の通信量やロボットの挙動を示す測定値ではない．

## ローカルで確認した結果

| 操作・条件 | 観測した結果 | 関連 |
| --- | --- | --- |
| 相手 1 名・データ 1 件を Call → Close | 登録 1 → 1 件，`unsubscribe` 0 回，表示削除 1 回．受信関数を再度呼ぶと本文を中継．データのみの再 Call は false． | A1 |
| 映像 640 × 360 の座標 (320, 90) で単クリック・ダブルクリック | 300 ms の単クリックタイマー，比率 (0.5, 0.25)，宛先 `*`．ダブルクリックには `hand="palmup"` が付く． | A2 |
| 手動，続いて自律を送信 | `teleoperation_start`，`teleopemode=manual`，`teleoperation_end`，`teleopemode=auto` の順に 4 件．すべて `*`． | A2・A3 |
| 自分宛て，他人宛ての本文を受信 | 自分宛てのみ模擬 WebSocket に転送．`forwardcmd=sample` は接頭辞を含むまま転送． | A2 |
| 準備後にカメラ送信変更，映像別配信 OFF | 旧関数 `makeLocalStream` を代替したうえで前者は `remotePeerIDMediaConMap`，後者は `videoObj` が未定義． | A4 |
| ローカル映像 1 本で録画 → 10 断片 → 配信開始 → 1 断片 | 配信前の録画用配列と送信用配列に各 10 件．模擬ソケットへの送信は 0 番から 10 番まで合計 11 件．WebM ヘッダー解析を省略し，連番で時系列を確認． | A4 |
| Context 作成を失敗させる／映像 1 件の購読をすべて失敗させる | 前者は Ready が無効のまま．後者は `callRemoteOne` が true． | B1 |
| 入室済みユーザー名を空の連絡先に入力 | Call が無効のまま．手動で `updateLoginInfo()` を呼ぶと有効． | B1 |
| SFU，カメラ 0 台，マイク 1 本で Ready → 致命的エラーのハンドラーを呼び出す | 初期公開は音声 SFU，データ P2P．再入室処理での公開は 0 件． | B2 |
| 初回 Ready と「音声を送らない」の選択 | 初回はローカル用と SkyWay 用の取得が各 2 回．送信なしは両方に `none` を機器 ID として指定． | B3 |
| 通常のスクリプト順で入力要求の Send を呼ぶ | `typeof answerRequest` は `boolean`，呼び出しは `TypeError`． | B4 |
| A，B の順に要求を追加し，B から回答済み通知 | 画面表示を代替してキューを確認．A が消え，B が残る． | B4 |
| 同じ共有映像を既存公開と新規公開の両経路に渡す | 前者は `subscribeVideo`，後者は `subscribeShareDisplay` を呼ぶ． | B5 |
| 映像なしのローカル録音 | MediaStream 相当の引数で `audioObj.getAttribute is not a function`． | B6 |
| 二重引用符を含む発話／描画データに `points` だけを指定 | 発話の内側の JSON が構文エラー．該当 Canvas の描画では `tracks.length` を読めず例外． | B7 |
| 起動設定とファイル | `a;b` は 2 件，`a,b` は 1 件．`rosframeid` の指定で null 参照．付属のボタン定義 6 件と 3 件は JSON として読め，全要素に id と label があった． | C4・C5 |

## Close の最小再現

A1 だけを再確認するための独立した例．対象版の `Ninjutsu2` を作業ディレクトリにして，次のコードを Node.js の ES モジュールとして実行する．ネットワーク，実トークン，カメラは使わない．ここでは `skyway2.js` のみ読み込む．

```js
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'

const calls = []
const peer = { id: 'm2', metadata: '{"userName":"robot"}' }
const pub = { id: 'd1', publisher: peer, contentType: 'data' }
const stream = { onData: { add() {}, remove() {} } }
const me = {
  id: 'm1',
  async subscribe() {
    return { stream, subscription: { id: 's1', publication: pub, stream } }
  },
  async unsubscribe(id) { calls.push(id) }
}
const ctx = createContext({
  skyway_room: {}, crypto: { randomUUID: () => 'test' },
  setTimeout, console, me, peer, pub,
  removeRemoteVideo() {}, addInformation() {}
})
ctx.window = ctx
const run = code => runInContext(code, ctx)
run(readFileSync('js/skyway2.js', 'utf8'))
run(`gRoom = { name: 'demo', members: [peer], publications: [pub] }
     gMe = me
     gMyName = 'operator'
     gMyDataStream = { write() {} }`)
await ctx.callRemoteOne('robot')
const before = run('subsByPubId.size')
await ctx.closeRemote('robot')
console.log({ before, calls, after: run('subsByPubId.size') })
```

現行結果は `{ before: 1, calls: [], after: 1 }`．この模擬条件での修正後の期待値は `{ before: 1, calls: ['s1'], after: 0 }`．これは購読解除の呼び出しと管理表の検査で，実際の受信停止は次の試験で確認する．

## 次に確認すること（未実施）

| 順番 | 条件 | 観測・判定する点 |
| --- | --- | --- |
| 1 | 制御系を模擬受信器に置換し，2 端末で Call → Close → 再 Call．相手退出・同時切断も実施 | 双方の購読件数，受信イベント，WebSocket の記録，表示が一致するか．切断後の転送が 0 件，再接続後は 1 操作が 1 件になるか． |
| 2 | 操作者 2 人・ロボット 2 台，同名表示，各カメラ 0，同時要求 | 操作権と一斉指示の要件を明確化し，選択外の制御系に指示が届かないか．別端末の回答が他の要求を消さないか． |
| 3 | P2P / SFU，カメラ 0・1・3・4 台，音声のみ，マイク交換，ミュート，遅延 | P2P の 4 台は拒否．実際の表示順と受信トラック番号，録画と公開音声の時間差，OFF 時の受信停止を測る． |
| 4 | 共有開始の前後に参加，共有音声あり・なし，ユーザーによる取得取消 | 窓，共有映像と通常映像，マイク・共有音声，共有終了後の片付けを確認する． |
| 5 | 録画と配信の各開始順，途中参加，長時間録画，受信器の遅延・停止 | 先頭と末尾，形式，再生時間，送信開始以前の断片の有無，メモリと送信待ち量を記録する． |
| 6 | 制御用 WebSocket のみ切断，通信断，トークン更新，再入室 | 表示の遷移，権限失効，再公開・再購読，古い操作の扱いを確認する．実機の停止・復帰条件と監視責任は外部制御系の仕様と照合する． |
| 7 | Chrome の Windows / Android，非 16:9 映像，タッチとドラッグ | 出力機器なしの端末，表示余白，位置ずれ，枠外や画面切替時の操作終了を確認する． |

実機確認の前に，ロボット側の受信プログラムが依存する本文の具体例，通信断で期待する動作，複数操作者の制御権の扱いを確認する．これらはこのリポジトリの静的な Web コードだけでは確定できない．
