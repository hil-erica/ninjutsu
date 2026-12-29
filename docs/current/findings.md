# 旧版 Ninjutsu2 の調査時点の問題一覧

[影分身のドキュメント一覧](../README.md) ｜ [旧版の構成](README.md) ｜ [通信仕様](protocol.md) ｜ [検証記録](verification.md)

対象は Ninjutsu2 の `8be3513`．優先順位は，ロボットへの意図しない指示，映像・音声の意図しない送信，接続不能，保守コストの順に影響を考えた提案．**実機が危険な動作をした，情報が流出したという観測はない．** 画面，SkyWay，外部ブリッジ，実機の各段階を区別している．

- **A**　実機に接続する前に扱いを決めたい項目．特に Close 後の受信，操作権，カメラや配信の停止確認を優先する．
- **B**　基本機能を再現する際に修正・試験したい項目．
- **C**　移行時に整理したい構造，設定，保守性の問題．
- **模擬** は本体 JS をローカルの代替環境で実行した結果．**静読** は実装の確認．実際の端末・SDK・制御系に依存する結果は推定として記した．

## A　切断・操作権・送信範囲

<a id="a1"></a>
### A1　Close で映像枠を消しても購読が残り得る〔模擬〕

[SkyWay の subscribe 戻り値](https://javascript-sdk.api-reference.skyway.ntt.com/room/interfaces/LocalRoomMember.html#subscribe) は `{stream, subscription}`．その内側の [RoomSubscription](https://javascript-sdk.api-reference.skyway.ntt.com/room/interfaces/RoomSubscription.html) が `id` と `publication` を持つ．

1. [skyway2.js 757–765](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L757-L765) は戻り値全体をさらに `subscription` に格納する．
2. [skyway2.js 808–825](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L808-L825) は `rec.subscription.publication.publisher.id` を探す．戻り値の階層が 1 段深いため一致せず，最後に表示だけを消す．個別の解除処理も同じ階層を仮定する．[skyway2.js 190–232](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L190-L232)
3. 公式形式の模擬データ購読 1 件で `unsubscribe` は 0 回，登録は 1 件残った．保持された受信関数に次の本文を渡すと WebSocket の送信処理に到達した．実際の切断後のパケット到達は未測定．
4. [P0 の追加試験](../P0.md) で，購読中の Close 後にも登録が残ることを確認した．さらに試験内だけで戻り値の階層を補正して解除を失敗させると，ループ外の `catch` が `pid` を参照して別の例外を起こす．2 件目の解除には到達せず，受信処理も残る．

**修正の判断基準**　相手 ID 単位で受信許可を先に取り消し，正しい Subscription とリスナーを解放する．相手からの通知，退出，再発信の順序が変わっても，Close 完了後はその相手の操作本文が中継されず，他の相手の接続が維持されること．Close は Room 退出や自分のカメラ公開の停止とは別操作．

### A2　映像を選んでも指示は全購読者宛てで，操作権の確認がない〔静読・一部模擬〕

- クリックの `remotepeerid` は本文の項目で，外側の宛先は `*`．モード変更，発話，ジェスチャも全購読者宛て．受信側の `getData` は対象ロボットや命令種別を検査する前に接続中の WebSocket へ渡す．複数台が購読していると複数の制御系まで届き得る．[ui.js 904–907](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L904-L907)，[control.js 209–230](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L209-L230)，[control.js 743–754](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L743-L754)
- `direct` も同じ DataStream を使い，宛先は表示名．受信時に `publisher` を引数に取るが `msg.from` と照合しない．入室者の表示名重複を防ぐ処理，操作者と観覧者の区別，制御権の排他や引き渡しがブラウザには見当たらない．チャット経由の強制退出処理にも役割判定がない．[skyway2.js 360–362](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L360-L362)，[skyway2.js 560–565](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L560-L565)，[skyway2.js 941–974](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L941-L974)，[control.js 850–861](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L850-L861)
- 接続時の相互購読は自動で試みる．`remoteuserid` で登録しなかった相手も UI に追加する．映像操作 OFF や画面ロックは権限の取り消しにならない．[skyway2.js 235–264](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L235-L264)，[chat.js 337–365](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L337-L365)

**確認したいこと**　全台への一斉指示が必要な操作を特定する．送信者，対象，許された命令，操作権の期限をどこで保証するかを決める．外部ブリッジと制御系の既存チェックを確認し，信頼できる受信側で検証する．[OWASP の WebSocket 認可指針](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html#message-level-authorization)

### A3　通信断や状態切替の結果を操作者が確かめられない〔静読〕

手動／自律は 2 通を続けて書き込み，ローカルのアイコンと変数を更新する．DataStream 準備前には送信が省略される．受信確認，状態の読み戻し，操作の有効期限，指示重複の排除，通信断時の安全状態への移行確認はブラウザ内に見当たらない．要求への回答機能は別系統．[control.js 102–119](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L102-L119)，[control.js 209–242](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L209-L242)，[skyway2.js 941–957](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L941-L957)，[globals.js 31–51](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/globals.js#L31-L51)

**確認したいこと**　外部制御系でのタイムアウト，停止・保持条件，再接続時の操作権と復帰手順を確認する．動作ごとに安全な状態は異なり得る．「自律に戻す」を停止と同一視しない．

### A4　カメラとローカル配信の OFF が送信停止につながらない〔模擬〕

- 接続後の `send to users` は未読込の旧 `skyway.js` の `remotePeerIDMediaConMap` を参照．`ReferenceError` となり，現行のカメラ公開 `gLocalCamPubs` は変更されない．初期 Setup でのカメラ除外は別経路．[device2.js 441–449](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L441-L449)，[device2.js 980–1008](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L980-L1008)，[skyway2.js 391–423](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L391-L423)
- 映像別の `streaming to local` を外すと `videoElement` を取得した後に未定義の `videoObj` を読むため，停止関数へ到達しない．[mediastreamer.js 435–459](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L435-L459)
- 録画のみでも断片を配信用キューに蓄積する．録画を続けてから同じ映像の配信を開始すると，**配信開始以前の録画分も送信され得る**．録画した模擬データ 10 件を保持したまま配信を開始すると，次の 1 件と合わせて 11 件送信された．[mediastreamer.js 39–69](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L39-L69)，[mediastreamer.js 117–156](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L117-L156)，[mediastreamer.js 323–335](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L323-L335)

**修正の判断基準**　カメラ公開，録画，ローカル配信を個別に制御し，UI と送信側・受信側の両方で停止を確認する．配信開始以前のデータの扱いを明示し，キューの上限と遅延時の扱いを決める．

### A5　署名用の秘密鍵をブラウザと起動 URL で扱う〔静読〕

`apiKey` はトークン署名用の秘密鍵．BAT は鍵を含む URL を組み立てて表示し，証明書エラーを無視する設定で Chrome を起動する．入力済みの URL は履歴やログに残る可能性がある．ブラウザで生成するトークンは有効期間 24 時間，Room と Member の名前が `*` で Room の close 権限も含む．配布用 BAT で確認した値はプレースホルダー．[kagebunshin2launcher_robot.bat 5–30](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/utils/kagebunshin2launcher_robot.bat#L5-L30)，[globals.js 123–145](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/globals.js#L123-L145)，[skyway2.js 302–315](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L302-L315)

**移行時の方針案**　認証済みの端末・利用者に必要な範囲のトークンをサーバー側で発行する．秘密鍵をクライアントへ渡さず，更新経路を設け，ローカル接続の証明書も検証できるようにする．ZIP 内にある `keystore.jks` の用途・配布範囲も確認する．鍵の中身や実運用での使用有無は未調査．[SkyWay の認証・認可フロー](https://skyway.ntt.com/ja/docs/user-guide/authentication/skyway-auth-token/)

### A6　受信文字列を HTML として解釈する箇所がある〔静読〕

相手の表示名，チャット本文，要求ラベル，行動候補の表示に `innerHTML` を使う．意図したテキスト以外の HTML が UI に入り得る．通常のラベルと本文は `textContent` で描画し，固定 SVG 等と処理を分ける．[chat.js 439–447](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L439-L447)，[control.js 350–388](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L350-L388)，[ui.js 156–160](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L156-L160)，[ui.js 1621–1627](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1621-L1627)．[OWASP の DOM 出力指針](https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html#rule-6-populate-the-dom-using-safe-javascript-functions-or-properties)

## B　接続，機器，操作，記録の不具合

### B1　接続が失敗しても表示から判断しづらい〔模擬〕

- `gotoStandby` でボタンを無効化した後の例外に対する復旧経路がない．Context 作成失敗時に `Trying to log in...` のままになった．入室後，公開が完了する前に Setup を閉じるため，途中失敗時の復旧も難しい．[skyway2.js 338–373](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L338-L373)，[skyway2.js 484–487](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L484-L487)
- `callRemoteOne` は映像・音声の**公開が存在する**だけで成功扱いにできる．映像 1 件の購読が失敗しても戻り値は true だった．データ購読の成否も別表示が必要．[skyway2.js 579–640](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L579-L640)
- Add user で空欄を追加すると Call が無効．入室済みの名前を入力しても変更時の再評価がない．次の参加者一覧更新まで発信できない場合がある．[chat.js 128–169](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L128-L169)，[chat.js 220–265](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L220-L265)

### B2　再接続後に同じ状態が復元されない〔静読・一部模擬〕

`onFatalError` は同じトークンを使って Context・Room・Member を再作成する．再公開，再購読，Room のイベント再登録，新しい Context へのエラー監視，旧状態の破棄がない．模擬呼び出しで再公開は 0 回．トークンの期限前更新処理も見当たらない．通常の一時的な切断と致命的エラーを分けて確認する．[skyway2.js 345–361](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L345-L361)，[skyway2.js 435–482](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L435-L482)，[SkyWay の切断処理](https://skyway.ntt.com/ja/docs/cookbook/javascript-sdk/connection-error-handling/)

購読キューを通るのは一括購読側のみ．新規公開は別経路で，手動発信中の公開を取りこぼしたり重複して処理する余地がある．退出後に Member を引けない場合，表示削除だけで戻る．`subQueues` や購読対象集合の後始末も不完全．[skyway2.js 542–555](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L542-L555)，[skyway2.js 629–665](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L629-L665)，[skyway2.js 794–807](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L794-L807)

### B3　マイク選択・ミュート・遅延の適用先が一致しない〔模擬・静読〕

- 初回 Ready で `standbyDevice` と `gotoStandby` の双方が `getSelectedMicStream` を起動．模擬環境でローカル用，SkyWay 用を各 2 回取得した．機器を再取得する際の古いトラック，AudioContext，入力イベントの後始末も不足．[device2.js 1086–1106](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L1086-L1106)，[skyway2.js 365–386](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L365-L386)
- 送信なしの選択値は `none`，判定は `don't send audio`．取得処理は実際に `deviceId.exact="none"` で呼ばれた．既存マイクの停止を保証できず，失敗時も旧ストリームが残り得る．[device2.js 312–318](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L312-L318)，[device2.js 424–437](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L424-L437)，[device2.js 767–780](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L767-L780)
- 遅延と音量は Web Audio を経るローカル音声に反映．SkyWay は別のマイク入力を公開する．音量操作でチェックを ON にしても `change` が発火せず，SkyWay のミュートと UI が食い違う可能性がある．[device2.js 846–969](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L846-L969)，[skyway2.js 382–386](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L382-L386)

<a id="b4"></a>
### B4　自由入力の Send と複数人の要求処理が壊れる〔模擬〕

- `control.js` の関数 `answerRequest()` を後から `setting.js` の `var answerRequest=true` が上書きする．自由入力の Send は `TypeError`．通常の選択ボタンは別関数なので影響が異なる．[kagebunshin.html 52–65](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L52-L65)，[kagebunshin.html 724–725](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L724-L725)，[control.js 611–639](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L611-L639)，[setting.js 1–4](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/setting.js#L1-L4)
- `someoneanswered` の受信で送信元・要求 ID を照合せず先頭を取り除く．A と B の順で待機中に B から通知すると，A が消え B が残った．回答済みの端末に次の要求がある場合も誤って消し得る．[control.js 544–550](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L544-L550)，[control.js 776–797](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L776-L797)
- 選択肢に補足入力が複数あると `var inputReq` を各ハンドラーが共有する．自由入力の回答関数もページ全体の同名欄を集める．モーダルと要求ごとに入力範囲を持たせたい．[control.js 390–431](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L390-L431)，[control.js 615–624](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L615-L624)

### B5　既存の画面共有と途中からの画面共有で経路が変わる〔模擬・静読〕

既存の `share_display` は最後に通常映像として処理し，後から追加された場合だけ共有専用窓に渡す．通常映像経路では track 省略によりカメラ 0 と衝突し得る．音声を送信者ごとに 1 本しか採用せず，マイクと共有音声の両立も保証できない．共有選択を取り消した場合の戻り値を確認せず `.track` を読む．[skyway2.js 599–625](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L599-L625)，[skyway2.js 645–665](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L645-L665)，[sharescreen.js 283–296](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/sharescreen.js#L283-L296)

### B6　録画の開始順序と停止処理に依存して記録が欠ける〔静読・一部模擬〕

| 条件 | 現行の処理と影響 |
| --- | --- |
| 自分の映像なし，音声あり | MediaStream を要素用の `addAudioRecorder` へ渡す．模擬環境で `getAttribute is not a function`．[mediastreamer.js 509–517](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L509-L517)，[mediastreamer.js 558–570](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L558-L570) |
| 録画・配信の途中で相手が参加 | `addRemoteVideo` 内で録画・配信を試みた後に `srcObject` を代入する．対象が null のため，新規映像が漏れ得る．[skyway2.js 88–92](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L88-L92)，[ui.js 217–224](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L217-L224)，[mediastreamer.js 275–277](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L275-L277)，[mediastreamer.js 544–554](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L544-L554) |
| 録画停止 | `stop()` 直後に録画フラグを下げ，Blob を作る．非同期の最後の `dataavailable` を待たないため，末尾が欠け得る．[mediastreamer.js 465–478](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L465-L478)，[W3C の MediaRecorder 停止手順](https://www.w3.org/TR/mediastream-recording/#dom-mediarecorder-stop) |
| 長時間利用 | 保存断片をメモリに保持し，配信待ちの容量制限もない．遅延した URL 解放処理はループ終了後の添字を参照する．[mediastreamer.js 117–156](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L117-L156)，[mediastreamer.js 611–629](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L611-L629) |

### B7　入力内容と対象数でメッセージ処理が変わる〔模擬・静読〕

- Say は入力を JSON 文字列に直接連結し，引用符入りの発話で本文が不正になった．ユーザー名，行動 ID，自由入力の回答にも同様の組み立てがある．オブジェクトを作ってからシリアライズし，受信時は形式を検証する．[control.js 14–25](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L14-L25)，[control.js 617–624](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L617-L624)，[ui.js 1743–1750](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1743-L1750)
- 描画で `points` と `tracks` の存在を仮定する．行動ボタンの DOM ID が点 ID またはトラック番号だけで，選択中の対象も全員で共有する．2 台のカメラ 0 に同じ点 ID を出すと干渉し得る．[ui.js 1379–1395](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1379-L1395)，[ui.js 1438–1460](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1438-L1460)，[ui.js 1586–1595](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1586-L1595)，[ui.js 1655–1678](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1655-L1678)
- 遠隔映像の入力はマウスイベントを使い，座標は 16:9 の表示枠を基準にする．別の縦横比，タッチ，枠外への移動，操作スイッチを途中で切った場合の終端イベントは要試験．[video.css 70–98](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/css/video.css#L70-L98)，[ui.js 181–193](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L181-L193)，[ui.js 1130–1158](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/ui.js#L1130-L1158)

### B8　カメラの番号がローカル録画と操作画面で変わる〔静読〕

ローカル録画のファイル名はカメラのプレビュー作成順 `numView - 1` を使う．相手画面の操作対象は，選択と並べ替えを反映した公開時の番号を使う．例えば最初のカメラを外し 2 台目だけを選ぶと，初回列挙時の録画名は `robot_1.webm`，遠隔操作は `trackid=0` になる．再列挙でも `numView` はリセットされず，古いプレビューの DOM を削除するだけでトラック停止と Map の破棄をしていない．機器・公開番号・録画名の対応を記録し，再取得時の機器解放を確認したい．[device2.js 76–96](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L76-L96)，[device2.js 402–416](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L402-L416)，[skyway2.js 391–398](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L391-L398)，[mediastreamer.js 544–549](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/mediastreamer.js#L544-L549)

## C　保守性と運用

| ID | 観点 | 根拠と影響 |
| --- | --- | --- |
| C1 | グローバル名の衝突 | B4 に加え，`skyway2.js` の Promise 版 `sleep` が `control.js` のビジーループに置き換わる．接続中に 10 / 30 ms ずつメインスレッドを占有．`optionalButtonClicked` も後勝ち．[skyway2.js 584–623](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L584-L623)，[skyway2.js 789–791](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L789-L791)，[control.js 30–34](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L30-L34)，[option.js 224–231](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/option.js#L224-L231) |
| C2 | UI と通信状態の結合 | ボタンの文字列 Call / Close と `.click()` が状態判定と接続制御を兼ねる．JSFrame の読み込み順やボタンの有効状態に依存．チャットとゲームパッドで `isShow` も共有する．[chat.js 172–195](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L172-L195)，[chat.js 337–366](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/chat.js#L337-L366)，[gamecontroller.js 67–93](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/gamecontroller.js#L67-L93) |
| C3 | 再現可能性 | SkyWay，Sortable に latest，JSFrame・Split にバージョン未固定の CDN URL．コードが同じでも配布物が変わり得る．Ninjutsu2 内に依存ロックや自動試験一式は見当たらない．[kagebunshin.html 9–69](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L9-L69) |
| C4 | 設定解析・画面 | URL は `split('=')` で 2 要素目だけ読むため，未エンコードの `=` 以降を失う．`rosframeid` は対象 DOM が無効．配信用ポート編集には未定義変数があり，証明書リンクも表示 8200 に対して href が 82000．[globals.js 89–112](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/globals.js#L89-L112)，[globals.js 195–208](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/globals.js#L195-L208)，[setting.js 91–97](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/setting.js#L91-L97)，[kagebunshin.html 643–663](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/kagebunshin.html#L643-L663) |
| C5 | ファイル取り込み | 複数ファイル選択時に読み込みコールバックが `var reader` を共有する．最後のファイルを重複して読む，未完了の結果を読むなどの可能性．JSON 不正時の画面通知も見当たらない．[option.js 171–222](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/option.js#L171-L222) |
| C6 | ログと障害解析 | 受信本文・発話・回答内容・機器 ID をコンソール出力する一方，一部の再生・解放エラーを空の catch で無視する．記録する接続状態と伏せる本文を分けたい．[control.js 618–625](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L618-L625)，[control.js 743–748](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/control.js#L743-L748)，[device2.js 246–267](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/device2.js#L246-L267)，[skyway2.js 490–535](https://github.com/hil-erica/hil-erica.github.io/blob/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2/js/skyway2.js#L490-L535) |

## 次の段階での判断順

1. **現行の外部仕様を固定する．** 実際の相手が使う本文，トラック番号，要求・回答を機密情報を除いて照合する．既存の綴りや大小文字を機械的に直すと互換性を壊し得る．
2. **何を止めるかを決める．** Close，退室，映像 OFF，操作権解除，通信断を区別し，各段階で止まるべき受信・送信・実機動作を合意する．
3. **模擬接続で判定できるようにする．** [検証記録](verification.md) の条件でまず 1 対 1，次に複数操作者・複数台を試す．SDK，制御メッセージ，機器，表示を分けると同じ試験を移行先にも使える．

ここまでが現状評価．移行先の技術選定や既存機能の廃止は決めていない．
