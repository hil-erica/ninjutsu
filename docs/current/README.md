# 旧版 Ninjutsu2 の構成と画面

[影分身のドキュメント一覧](../README.md)

対象は [hil-erica.github.io の 8be3513](https://github.com/hil-erica/hil-erica.github.io/tree/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2)（2026-06-15）の [kagebunshin.html](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html)．今後の移行で，どの挙動が外部システムとの約束で，どこが修正候補かを判断するための記録．リンクの行番号はこの版に固定した．

**操作者とロボット側 PC は同じページを開く．** ブラウザ同士は SkyWay Room で音声，映像，操作データを交換する．ロボット側 PC のブラウザは受け取った操作を WebSocket で外部プログラムに渡す．発話，視線，腕の動作，WorkingMemory への反映は外部プログラム側の責務で，ブラウザの送信成功から実行結果は判断できない．

| 読みたい内容 | 資料 |
| --- | --- |
| 起動，接続，画面，設定，どのコードが動くか | このページ |
| SkyWay と WebSocket の境界，操作・応答の具体例，README との差 | [通信仕様](protocol.md) |
| 切断，操作権，録画などの問題と優先順位 | [問題一覧](findings.md) |
| ローカルで再現した挙動，未確認事項，次に行う試験 | [検証記録](verification.md) |

## 通信の全体像

```mermaid
flowchart TB
  O["操作者のブラウザ<br/>映像表示・入力・応答"]
  R["ロボット側のブラウザ<br/>カメラ・マイク・中継"]
  B["外部ブリッジ／ロボット制御系"]
  M["メディア受信ツール<br/>必要に応じて UDP 等へ"]
  O <-->|"SkyWay 音声・映像　P2P または SFU"| R
  O <-->|"SkyWay DataStream　P2P"| R
  R <-->|"制御用 WebSocket　既定 8000"| B
  R -->|"録音・映像の断片　既定 8100 / 8200 から"| M
```

図は操作者 1 人とロボット 1 台の例．Room には複数メンバーが入れる．両端で同じ機能を使えるため，操作者側でも WebSocket 接続，ローカル配信や録画が可能．制御用 WebSocket と映像ごとの配信用 WebSocket は独立している．

- **操作の往路**　映像クリック → 操作者がメッセージを配信 → 購読側が宛先を判定 → ロボット側の WebSocket に本文を転送．多くの操作は全購読者宛て．映像を選んでも，通信相手がその 1 台に限定されるわけではない．
- **フィードバックの復路**　ロボット側の WebSocket に届いたテキスト → そのブラウザが配信 → 操作者の画面で対象領域を描画，または選択・入力を要求．回答は要求元の表示名宛て．
- **外部との境界**　設定画面から入手できる ZIP に WSS–TCP ブリッジや WSS–UDP 変換ツールがある．ブラウザが直接送るのは WebSocket まで．実運用の配線，制御系の認可や通信断時の停止動作は未確認．[kagebunshin.html 610–645](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L610-L645)，[control.js 743–862](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L743-L862)

## 起動から切断まで

| 段階 | 現行の処理 | 実装 |
| --- | --- | --- |
| 1. 起動 | Setup を表示．JSFrame を準備し，保存した通信方式・解像度と URL 設定を反映．初回は P2P，1080，映像操作 OFF，マイク ON． | [kagebunshin.html 739–747](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L739-L747)，[globals.js 78–158](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/globals.js#L78-L158) |
| 2. get devices | マイク・カメラの許可を求め，機器を列挙．カメラは順に開いてプレビューし，取得失敗分を無効化．選択，ドラッグでの並び替え，マイク・スピーカーのテストができる．処理後に Ready を有効化． | [device2.js 123–205](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L123-L205)，[device2.js 224–397](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L224-L397) |
| 3. Ready | P2P 時は選択カメラ 3 台までというアプリ側の制限．User ID，Room ID，Application ID，API Key を必須としてトークン生成，Context 作成，Room の取得または作成，入室を行う． | [device2.js 1131–1146](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L1131-L1146)，[skyway2.js 302–365](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L302-L365) |
| 4. 自分の配信 | Setup を閉じて機器・各パネルを初期化．マイク，選択したカメラ，データの順に公開する．マイクとカメラには各端末の P2P / SFU 設定を適用し，データは P2P に固定． | [globals.js 53–75](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/globals.js#L53-L75)，[skyway2.js 368–446](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L368-L446) |
| 5. Call | Users の Contact に相手を登録し，入室中の相手を Call．相手の既存データ，音声 1 本，映像を購読し，その後の追加公開を追う．自分の公開で相手との接続を検知すると，相手の Call 操作も自動で試みる． | [chat.js 128–196](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L128-L196)，[skyway2.js 235–278](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L235-L278)，[skyway2.js 560–665](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L560-L665) |
| 6. Close | 相手に `communication=close` を送り，相手ごとの購読を解除して表示を消す設計．Room には残り，自分の公開も継続する．**解除が抜ける問題を模擬環境で確認**．ページ終了時には別途 WebSocket を閉じて `logout()` を呼ぶ． | [skyway2.js 794–826](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L794-L826)，[globals.js 31–51](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/globals.js#L31-L51)，[問題 A1](findings.md#a1) |

**Ready，Call，ロボット操作可能の 3 状態は別々に扱う必要がある．** 現状は入室直後に `isReady` が立つ．購読の成功，制御用 WebSocket の接続，ロボット側の操作許可はこのフラグから判断できない．

## 画面と操作

| 機能 | 実装から読み取れる挙動 |
| --- | --- |
| メイン／サブ映像 | 最初の受信枠をメインに，後続をサブに配置．昇降格・並べ替え・領域の高さ調整・出力先選択が可能．同じ送信者の音声を各映像に複製し，トラック番号が 1 以上の映像は初期ミュート．映像なしなら音声用の枠を作る．[ui.js 131–264](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L131-L264)，[skyway2.js 667–733](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L667-L733) |
| 映像操作スイッチ | `teleopemode` は映像上の Canvas とマウス入力を切り替える．クリック，ダブルクリック，ドラッグ，対象ごとの行動選択を扱う．OFF でも Say，表情，モード指示などは送れる．[ui.js 1317–1371](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1317-L1371) |
| ロボットの自律／手動 | 別のアイコンで `auto` / `manual` を指示．初期値は画面上の `auto`．接続時にロボット状態を照会・同期する経路は確認できない．`semi-auto` の関数はあるがメニューはコメント内．[kagebunshin.html 261–307](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L261-L307)，[control.js 209–242](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L209-L242) |
| ジェスチャ・表情・発話 | 手形は `palmup`，`pointing`，`palmside`，`raisehand`．うなずき・挨拶，表情の自動／正／負，感情平面，興味度，Say，JSON で追加するコマンドボタンを備える．[option.js 97–138](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/option.js#L97-L138)，[option.js 171–285](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/option.js#L171-L285) |
| 対話 | Contact と Chat は `usercontact.html`．全員宛てと個人宛てを選べる．外部からの選択・入力要求はキューに積み，モーダルを順に表示する．通知音・環境音の制御もある．[chat.js 384–459](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L384-L459)，[control.js 344–661](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L344-L661) |
| 画面共有 | `sharingscreen.html` が送信プレビュー．共有映像と，取得できた場合は音声を個別に公開．受信表示には別窓 `sharedscreen.html` を使用する経路がある．開始の順序で表示先が変わる．[skyway2.js 831–884](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L831-L884)，[sharescreen.js 494–568](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/sharescreen.js#L494-L568) |
| 録画・ローカル配信 | MediaRecorder を要素ごとに使い，録画停止時に個別の WebM ダウンロードリンクを作る．ローカル配信は設定の Start Streaming で開始．送信元ごとにポートを割り当てる．[mediastreamer.js 194–315](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L194-L315)，[mediastreamer.js 465–629](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L465-L629) |
| その他 | Settings で指定した外部ページを JSFrame に表示．Information は一部エラーを日時付きで表示．左上アイコンのロックは映像による目隠しで，通信や操作権の解除処理はない．[externalwebsite.js 10–41](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/externalwebsite.js#L10-L41)，[information.js 62–76](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/information.js#L62-L76)，[kagebunshin.html 767–778](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L767-L778) |

## 起動設定と保持される値

起動 BAT の例では，両端とも 720 を指定する．[kagebunshin2launcher_ope.bat 9–18](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/utils/kagebunshin2launcher_ope.bat#L9-L18) は `teleopemode=true`，[kagebunshin2launcher_robot.bat 9–18](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/utils/kagebunshin2launcher_robot.bat#L9-L18) は `autowebsockconnect=true` と `streaming2local=true` を追加する．各例の ID・鍵はプレースホルダー．URL や画面への秘密鍵の入力は現状の記録であり，移行先の運用には推奨しない．

| クエリ名 | 反映先・既定値・注意点 |
| --- | --- |
| `myuserid`，`myroomid` | 表示名，Room 名．入室時に前後の空白を除去．表示名は Member の `metadata.userName` に設定． |
| `appid`，`apikey`，`skywaykey` | Application ID とトークン署名用の秘密鍵．後ろの 2 つは同じ入力欄． |
| `remoteuserid` | `;` 区切りで連絡先を事前登録．自動発信や接続許可リストの機能はない． |
| `capturesize` | `1080` / `720` / `360`．カメラを開く時点の希望解像度．設定を後で変えても既存ストリームには再適用されない． |
| `teleopemode`，`answerrequest` | 映像操作は既定 OFF，要求の画面表示は既定 ON．後者を OFF にしても WebSocket への転送は行われる． |
| `micdelay` | 秒単位，画面の範囲は 0～1，初期値 0．録画・ローカル用の音声経路に適用．SkyWay 送信には別の音声を取得している． |
| `websocketurl`，`autowebsockconnect` | 制御用の既定は `wss://127.0.0.1:8000`，自動接続 OFF．ON 時は初期化後 10 秒周期で接続を試し，成功で停止し，切断後に再開． |
| `streaming2local`，`streamingwebsocketurl` | 既定 OFF．配信用のホストは `wss://127.0.0.1`，開始ポートは自分 8100，相手 8200．ポートは画面で変更可能． |
| `externalwebsiteurl`，`speechhistoryurl` | 同じ外部ページ欄．既定はローカルの対話コンソール．Open で表示． |
| `videomutemode`，`vcodec` | 値の代入は残るが，読み込まれる SkyWay 2 の公開・購読処理では参照されない． |
| ROS 関連 | `autorosconnect`，`roswebsocketurl`，`sendvideo2ros` は無効．`rosframeid` だけは存在しない入力欄を参照する． |

設定の根拠は [globals.js 78–212](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/globals.js#L78-L212)，[setting.js 1–127](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/setting.js#L1-L127)，[control.js 244–333](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L244-L333)．通信方式，カメラの選択と順序，マイク・スピーカーのラベル，解像度は localStorage に保存する．解像度は URL 指定を優先する．同型カメラはラベルだけで復元すると区別が難しい．[device2.js 320–371](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L320-L371)，[device2.js 1054–1128](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L1054-L1128)，[skyway2.js 41–49](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L41-L49)

## 移行対象を見分けるためのファイル地図

- 入口は [kagebunshin.html 9–69](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L9-L69)．ローカルの通常スクリプト 17 本と HTML 内の処理がグローバル変数・関数を共有する．Bootstrap，jQuery，JSFrame，SkyWay Room，Howler，Sortable，Split などを CDN から読み込む．現行 README のサポート記載は Windows / Android の Chrome．端末別の動作は未検証．
- **現行の主要経路**　`globals.js` / `setting.js` が設定，`device2.js` が機器，`skyway2.js` が Room とデータ，`chat.js` が接続 UI，`control.js` が命令と制御用 WebSocket，`ui.js` が映像と操作，`mediastreamer.js` が録画とメディア配信を担当．`communication.js` は `loginUsers`，`makeLocalStream`，`forceLogout` などで今も参照される．
- **補助画面**　`option.js`，`sharescreen.js`，`information.js`，`externalwebsite.js` と各 HTML，SVG の置換処理 `deSVG.js`．`selectbehavior.js` の独立画面は標準の初期化対象に入っておらず，通常の行動選択は `ui.js` 内のドロップダウン．
- **通常画面からの入口が見当たらないもの**　`gamecontroller.js` は読み込むが，起動ボタンが本体とオプションの両方でコメント内．`ros.js` は読み込むが ROS ライブラリ・設定 UI が無効．[kagebunshin.html 336–348](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L336-L348)，[option.html 35–48](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/option.html#L35-L48)，[setting.js 35–64](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/setting.js#L35-L64)
- **入口から未読込**　旧 `device.js`，`skyway.js`，`recorder.js`，`optiononpage.js`．`InsightFaceManager.py` もこの Web ページから呼ばれる経路は確認できない．別用途での利用可否は未調査．
