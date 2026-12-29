# 旧版 Ninjutsu2 の通信仕様と互換性

[影分身のドキュメント一覧](../README.md) ｜ [旧版の構成](README.md) ｜ [問題一覧](findings.md) ｜ [検証記録](verification.md)

対象は Ninjutsu2 の `8be3513`．以下はブラウザ内で観測・確認した形式．値は説明用の例で，外部のロボット制御ソフトがどの項目を必須とするかは未確認．

## 1. Room 内の識別子と公開単位

| 対象 | 現行の扱い |
| --- | --- |
| Room | `myroomid` の名前で `SkyWayRoom.FindOrCreate`．Room 作成時に type を指定せず，公開ごとに通信方式を選ぶ．[SkyWay の Room 仕様](https://skyway.ntt.com/ja/docs/user-guide/commons/default-room/) |
| Member | 入室時は `metadata: JSON.stringify({userName: userId})`．SDK の Member ID と画面の User ID は別．表示名は原則 `metadata.userName`，なければ `name`，次に `id`． |
| 通常音声 | `label=local_audio`，`track=0`．選択した P2P / SFU で公開する． |
| カメラ | `label=localVideo_0` 等，`track` は Ready 後に残った映像要素の順に 0 始まり．機器の恒久 ID ではない．通常音声，カメラ，データのメタデータには `id` と `userName` も入る． |
| データ | `label=data`，P2P．1 つの送信用 DataStream に全員宛てと個人宛ての両方を書き込む． |
| 画面共有 | `share_display` と `share_audio`．メタデータは `userId` と `userName` を含む．公開時に type と track を明示しない．自分の共有プレビューの入力には `trackid=-1` を使う． |

根拠は [skyway2.js 51–94](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L51-L94)，[skyway2.js 345–433](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L345-L433)，[skyway2.js 847–865](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L847-L865)，[sharescreen.js 84–106](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/sharescreen.js#L84-L106)．

## 2. DataStream と制御用 WebSocket の境界

例として，操作者が robot の 2 枚目の映像を 1 回クリックした場合を示す．SkyWay 上には外側の JSON を文字列化して書き込む．`body` 自体も文字列．空白は読みやすさのため調整した．

```json
{
  "v": 1,
  "id": "example-1",
  "type": "broadcast",
  "to": "*",
  "from": "operator",
  "room": "demo",
  "ts": 1700000000000,
  "body": "{\"peerid\":\"operator\",\"clickevent\":{\"remotepeerid\":\"robot\",\"trackid\":1,\"x\":320,\"y\":90,\"xratio\":0.5,\"yratio\":0.25}}"
}
```

受信側の制御用 WebSocket に送られるのは次の文字列．外側の `id`，`from`，`room`，`ts` はここで落ちる．

```json
{"peerid":"operator","clickevent":{"remotepeerid":"robot","trackid":1,"x":320,"y":90,"xratio":0.5,"yratio":0.25}}
```

1. `publishData(text)` は `type=broadcast`，`to=*`．`sendData(name,text)` は `type=direct`，`to=name`．`id` は原則 UUID，`ts` は `Date.now()`．購読者が受け取った後，`to` が自分の表示名か `*` かを判定する．個人宛ての内容を他の購読者から秘匿する仕組みはない．
2. `communication=close` は SkyWay 側で切断操作に分岐する．他の本文は `getData(from, body)` に渡り，WebSocket 接続中なら **画面側で命令を解釈する前に** そのまま転送する．未知の本文，チャット，要求，通知も含む．WebSocket 未接続時の保留・再送はない．
3. 逆方向は WebSocket の `event.data` を `publishData` へ渡す．通常はテキストを想定．受け取った端末自身での `getData` 呼び出しはこの経路にはない．`forwardcmd=` を取り除く処理はコメント内．外部ブリッジ内の処理は別途確認が必要．

根拠は [skyway2.js 734–755](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L734-L755)，[skyway2.js 925–978](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L925-L978)，[control.js 281–286](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L281-L286)，[control.js 743–862](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L743-L862)．

## 3. 操作画面からの本文

### JSON 文字列で送るイベント

外側の `body` に `{"peerid":"operator","イベント名":{...}}` の文字列を入れ，いずれも全購読者宛てに送る．`peerid` は操作したユーザー，`remotepeerid` は映像のユーザー．後者は本文中の情報で，宛先フィルターには使われない．

| イベント名 | イベント内の値・発火条件 |
| --- | --- |
| `clickevent` | `remotepeerid, trackid, x, y, xratio, yratio`．単クリック確定を 300 ms 待つ．手形は付かない． |
| `dblclickevent` | 同じ項目と `hand`．前のクリック位置から 100 px 以内かも判定する． |
| `dragevent` / `dragendevent` | ダブルクリックと同じ項目．直前のクリック等の近傍で 200 ms 押し続けるとドラッグ開始，移動中に更新．枠外で終了する経路は 1 秒後に座標 0，`hand="none"` を送る． |
| `playgesture` | `gesture` が `nodding` または `greeting`． |
| `selectbehaivorevent` | この綴りで送信．`remotepeerid, trackid, pointid, behaviordata`．`behaviordata` は選択肢の ID 文字列．トラック全体の行動は `pointid=""`． |
| `leftHandAnalogGestureStart` / `Move` / `End`，右手は `rightHand…` | 例は `rightHandAnalogGestureMove`．開始・移動は `xratio, yratio, hand`，終了は `hand`．ゲームパッドの通常 UI 入口は無効． |

座標の原点は表示 Canvas の左上．`x,y` は表示上のピクセル，`xratio=x/offsetWidth`，`yratio=y/offsetHeight`．カメラの元解像度や映像の余白を用いた補正はない．[ui.js 732–851](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L732-L851)，[ui.js 891–990](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L891-L990)，[ui.js 1130–1163](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1130-L1163)，[ui.js 1743–1751](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1743-L1751)，[control.js 37–46](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L37-L46)，[control.js 127–168](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L127-L168)

### 接頭辞付きの本文

| 本文 | 宛先と意味 |
| --- | --- |
| `tts={"tts":"こんにちは"}` | Say から全購読者へ送る．`debug=` で始まる入力は先頭を除き自端末の `getData` に入るため，ローカル WebSocket にも届き得る． |
| `optionalcommand=` ＋ JSON | 全購読者宛て．内蔵の表情，感情，興味度，運転モード，外部ファイルから生成したボタンが共用．ファイルは `buttons` 配列で，選んだ要素全体を送る． |
| `chat=` ＋ 文字列 | Chat の To が all なら全購読者，それ以外は指定表示名．強制退出用の特別な本文分岐も同じ経路にある． |
| `communication=close` | 接続相手の表示名宛て．受信側は `connectClick(from,"disconnect")` を実行． |

**運転モードの送信順**　いずれも `optionalcommand=` の後に `type="workingmemory"`，`scope="interaction"` を含む JSON を置く．次表では `name` と `string` の組を表記した．1 行で 2 通送る場合も，実行結果を待つ処理はない．

| 選択 | 1 通目 | 2 通目 |
| --- | --- | --- |
| 自律 | `teleoperation_end → end` | `teleopemode → auto` |
| 手動 | `teleoperation_start → start` | `teleopemode → manual` |
| 半自律（関数のみ） | `teleopemode → semi-auto` | なし |

感情は `type="internalstate"` と `internalstatetype="emotion"`，興味度は `internalstatetype="attractiveness"`．感情平面では `arousal=1−2yRatio`，`valence=2xRatio−1`．内蔵ボタンは変化時間に `changeduration` を使う．実例は [kagebunshin_optionbuttons.json](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/docs/kagebunshin_optionbuttons.json) の 6 件と [kagebunshin_optionbuttons_gaze.json](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/docs/kagebunshin_optionbuttons_gaze.json) の 3 件．[control.js 14–28](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L14-L28)，[control.js 178–230](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L178-L230)，[option.js 171–285](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/option.js#L171-L285)，[chat.js 384–393](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L384-L393)

## 4. 外部システムからの描画・要求・応答

### 描画と行動の選択

`drawoncanvas=` の後に次のような JSON を置く．使わない配列も空配列を指定する．`user` と描画対象の `peerid` が一致した Canvas を更新する．

```json
{
  "user": "robot",
  "points": [{
    "id": "person1", "trackID": 1, "type": "human", "label": "人",
    "xRatio": 0.5, "yRatio": 0.25, "radiusRatio": 0.1,
    "behaviorlist": [{"id": "hello.seq", "label": "挨拶"}]
  }],
  "tracks": []
}
```

- `points` の円は半径を `radiusRatio × Canvas 幅 ÷ 2` で描く．`squareobject` は中心座標と `widthRatio, heightRatio` で矩形を描く．`selected, currentpoint` が両方ある場合は選択表示に使う．
- `tracks` の要素は `track` と `behaviorlist` を使用．対象単位，トラック単位とも `behaviorlistautoclose` に対応．選択すると `selectbehaivorevent` を返す．[ui.js 1379–1485](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1379-L1485)，[ui.js 1562–1749](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1562-L1749)

### 要求と回答

| 本文 | 現行の挙動 |
| --- | --- |
| `request={"description":"選択","selectobjs":[{"id":"a","label":"挨拶"}],"timeout":10}` | 選択用モーダル．`type="input"` で補足入力を伴うボタンを作る． |
| `request={"description":"名前","inputobjs":[{"id":"name","description":"名前"}]}` | 自由入力用モーダル．型・必須項目の検証は行わない．Send の実行には [B4](findings.md#b4) の不具合がある． |
| `answerrequest={"selectdata":"a"}` | 選択回答．補足入力があれば `inputvalue` も付く． |
| `answerrequest={"answerdata":[{"name":"さとう"}]}` | 自由入力の回答関数が組み立てる形式．現状の Send からは到達できない． |
| `cancelrequest` | Cancel またはタイムアウト．`timeout` は秒．負値・未指定なら時間制限なし． |
| `someoneanswered=` ＋ 回答または取消本文 | 回答・取消を受けた端末が全購読者へ通知．他の操作者は待ち行列の先頭を取り除く．要求 ID との照合はない． |
| `sound=` / `bgm=` ＋ JSON | 効果音は `soundType`（newtype / info / warning）と `soundVolume`．環境音は `use, soundVolume, duration` を読む．フェードには固定値を使用する． |

回答と取消は要求元の表示名への `sendData` に加え，回答したブラウザ自身の WebSocket にも接続中なら送る．さらに `someoneanswered=` は回答本文を含むので，入力内容も他の購読者に再配信され得る．[control.js 344–549](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L344-L549)，[control.js 552–656](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L552-L656)，[control.js 720–837](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L720-L837)

## 5. README・起動例との相違

| 比較点 | 移行時に確認する現行挙動 |
| --- | --- |
| [起動例と設定](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/README.md#L26-L50) | URL 例だけでは Room ID，Application ID が不足．複数相手の区切りは README とコードが `;`，BAT の記入例が `,`．360 も選べる．`vcodec`，`videomutemode` の動作は旧実装と混同しない． |
| [README.md 62–82](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/README.md#L62-L82) | 送信は小文字 `xratio, yratio, trackid`．描画受信は `xRatio, yRatio, trackID`．単クリックには `hand` が付かない．手形の列挙も現行 UI と異なる． |
| [README.md 90–148](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/README.md#L90-L148) | ボタンの実送信は `optionalcommand=`．資料中に `otpionalcommand=` が混在．`forward=` と `forwardcmd=` の専用ヘッダー処理はブラウザ内で有効になっていない． |
| [README.md 168–205](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/README.md#L168-L205) | 描画例で `tracks` を省略すると，対象 Canvas がある場合に `tracks.length` で例外が起こり得る． |
| [README.md 269–288](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/README.md#L269-L288) | ローカル配信は開始操作が別．`new MediaRecorder(srcObject)` でコーデックを指定していない．WebRTC の交渉結果と保存・配信用の形式は別々に実測する． |
