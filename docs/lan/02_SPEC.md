# 影分身 LAN 直接接続モード 仕様書

[概要](../../README.md) ｜ [実装計画](03_IMPLEMENTATION_PLAN.md) ｜ [通信プロトコル v2](../protocol/v2/SPEC.md) ｜ [Room 共有・視線操作](../protocol/v2/GAZE.md)

**状態　実装済み・別 PC での受け入れ前**　[起動手順](01_RUNBOOK.md) ｜ [実測結果](04_VERIFICATION.md)

**目的**　対象は ninjutsu の新版同士。インターネットから切り離した LAN で、別々の PC をコールドスタートし、SkyWay の契約情報やロボット側での通話ごとの承認を使わずに遠隔操作する。既存の SkyWay 接続は引き続き利用できる。

## 1. 利用の流れ

1. 初回にロボット側 PC へ LAN 配布物とサーバー証明書を配置し、端末に発行元を信頼させる。アドレス、Room、機体の対応、時刻同期を設定する。
2. ロボット側で LAN 用ランチャーを起動。HTTPS サーバー、シグナリング、ロボットブラウザを起動し、既存の制御 WSS と接続して着信を待つ。Unity 配信では既存の対象ウィンドウ確認も行う。
3. 操作者は同じ LAN のブラウザで例として `https://192.168.10.20:8443/` を開く。接続方法「LAN 直接接続」で Room、ユーザー ID、相手を確認し、Ready → Call → 操作設定の「接続」と進む。操作者 PC に Node.js、ROS 2、SkyWay キーは不要。
4. 「操作可能」になったら、通常の影分身で映像、視線、3DViewer、手動操作を使う。Close で対象との通話を終了。退出で自分の全接続を閉じる。

### 構成

```text
操作者 PC                               ロボット側 PC（標準構成）
操作者ブラウザ O ── HTTPS / WSS ────── S  影分身の配信・Room・接続情報交換
        │                               │ WSS
        └──── WebRTC P2P ───────────── R  ロボットブラウザ ← Unity またはカメラ
             映像・音声・DataChannel    ├ 制御 WSS → TeleExistence_ROS2
                                        └ 映像 WSS → browser_media_bridge（利用時）
                                                     ↓ 既存の ROS 2 経路
                                             WorldTracker / MiracleHuman
```

S は ninjutsu に同梱する Node.js + `ws` のサーバー。静的ファイルと接続管理を担当し、映像、音声、操作本文、人物情報を転送・保存しない。S は複数の R で共用できる。各 R は自分の PC の ROS 2 だけに接続する。

| 経路 | 取り決め |
| --- | --- |
| O → S | HTTPS `/` で影分身を配信。シグナリングは同一オリジンの `wss://<host>:8443/lan/v1` を既定とする。 |
| R → S | ローカルランチャーの設定から同じシグナリング先へ接続。S と R が別の PC でもよい。 |
| O ⇄ R | 1 通話につき 1 本の `RTCPeerConnection`。音声・映像はメディアトラック。v2 制御は双方向のデータチャネル。 |
| R ⇄ ROS 2 | 既存のループバック WSS。制御は `/v2/control`、映像転送を使う場合は `/v2/media`。例は 8000 と 8100 以降。これらのポートは LAN へ公開しない。 |

サーバーの既定上限は 32 接続、1 接続あたり公開 16 件、シグナリング 128 KiB/件、1 秒に 160 件、交渉 15 秒。`server` 設定の `maxClients, maxPublications, maxBytes, maxRate, negotiationMs` で調整する。

**変更境界**　ninjutsu 内で完結させる。TeleExistence_ROS2 の既存設定と通信形式を使用し、共有の v2 スキーマ、WorldTracker、MiracleHuman は変更しない。初版の LAN モードは制御 v2 専用。旧版との通話、SFU、WAN 越しの接続、外部 STUN/TURN、モード間の自動切替は対象外とする。

## 2. 接続設定と配置

[初期設定](../../src/ui/setup.ts) に「LAN 直接接続」を追加する。通常起動での SkyWay 既定、ローカル確認、既存の 2 画面デバッグの起動条件を保つ。`mode=local` は従来どおり模擬通信。LAN モードの識別子は `lan`、専用配布物の既定は LAN とする。通話中の切替は退出後に行う。遠隔操作画面に常設の行やデバッグ表示を追加しない。

| 設定 | N2H.reception での例 | 要件 |
| --- | --- | --- |
| サーバー | `192.168.10.20`、`8443` | 配信元から補完。操作者は配信元と同じホストへ接続し、ロボットはランチャーの設定を使う。 |
| Room ID | `reception` | S の設定と ROS 2 の `v2_room` に一致させる。環境名 `N2H.reception` とは独立。 |
| 自分、相手 | `operator`、`robot` | Room 内で一意のユーザー ID。相手は名前と参加 ID で識別。 |
| 機体の対応 | `robot → N2H` | S の機体設定から検証した対応を O の `robots` に渡す。R は `robotId=N2H`。 |
| 操作 | `operators=*`、`v2_access: room` | Room 参加者に通話ごとの操作を許す。追加の申請、事前の操作者登録、現地係員の操作は不要。 |
| メディア | `front`、トラック 0 | 実カメラと Unity の配信元を区別。ROS 2 へ映像を転送する場合のみ `mediaProtocol=v2` を使用。 |

- LAN 選択中は SkyWay の App ID、API Key、トポロジー、TURN 設定を非表示にする。SDK 初期化、トークン発行、外部接続を行わない。SkyWay の入力値は LAN 設定やログに渡さない。
- R は従来の `127.0.0.1` 専用ページと許可済み Origin を維持する。LAN 公開ページは O 用に限定し、R の起動情報、制御・映像 WSS 設定、Unity ウィンドウ ID を配布しない。現在の `#skyway-robot` に依存する処理はローカル起動の検証と通信方式の選択に分ける。
- 同一 Room に入れる全員を操作者とみなす閉域運用。許可 LAN と設定済み Room に限定し、Room 一覧を外部公開しない。Room 名だけでは本人を識別できない。必要な配備では Room 共通の参加キーを設定できる。R の機体登録は別に検証し、一般参加者によるロボット名の取得を拒否する。
- `manual` 設定の配備を LAN モード側で自動解除しない。Room 共有の `roomControlId` と運転モードの `manual` は別の概念。[V2-12 の運用](../protocol/v2/GAZE.md) に従う。

## 3. シグナリングの契約

### 接続と識別子

WSS のサブプロトコルは `ninjutsu.lan.v1`。`v1` は接続管理だけの版番号で、DataChannel を流れる制御は v2。1 接続 1 Room。UTF-8 の JSON テキストを 1 オブジェクトずつ独立した WebSocket メッセージで送る。版、型、方向、状態、サイズを検査し、不正なメッセージは転送しない。

- `requestId` は送信側の要求ごとの UUID。応答では同じ値を返す。通知に要求 ID は不要。
- `memberId` は入室ごと、`callId` は通話ごとに S が新規発行する UUID。表示名、v2 の `sessionId`、`controlId` とは別に扱う。クライアント申告の送信元を採用せず、S が接続に結び付けた送信元を付ける。
- `publicationId` は公開元が発行する一意の ID。S は所有者と公開種別を照合する。`subscriptionId` は購読ごとに発行し、同じ公開を再購読しても使い回さない。
- S は参加者、公開一覧、通話の対応をメモリに保持する。退出時にその参加者と関連する情報を破棄する。S の再起動後に以前の参加や通話を復元しない。

### メッセージ

| 型 | 方向 | 主なフィールドと処理 |
| --- | --- | --- |
| `join` → `joined` | O/R → S → 要求元 | `room, user, role`。R は `robotId` とランチャーによる機体登録情報を添える。参加キーを使う場合はこの要求内でのみ渡す。S は `memberId, members, publications` を返す。 |
| `member.joined`、`member.left` | S → 同室 | `memberId, user, role`、R のみ `robotId`。入退室を通知。 |
| `publish`、`unpublish` | O/R → S | `publicationId, source` の登録または ID 指定の解除。`source` は既存の [Source](../../src/protocol/v1/metadata.ts) と同じ形式。 |
| `published`、`unpublished` | S → 同室 | `publisher, publicationId` と登録時の `source`。自分への通知が登録完了の応答を兼ねる。 |
| `call` → `call.started` | 発信者 → S → 両者 | `targetMemberId` で同室の O と R を結ぶ。`callId, operatorMemberId, robotMemberId` を返す。同一ペアの同時発信は 1 件に統合。 |
| `offer`、`answer`、`ice` | O ⇄ S ⇄ R | `callId, revision` と `description` または `candidate`。`tracks` は送信する `mid` → 公開 ID の表。offer は受信したい `mid` → 相手公開 ID の `receivers` も付ける。ICE 候補終了は `null`。 |
| `listening` → `call.ready` | 両者 → S → 両者 | `callId` と相手のデータ公開に対する `subscriptionId` を通知。双方の受信準備後に送信を解禁。 |
| `renegotiate` | R → S → O | `callId`。R の公開変更を受け、O が次の交渉を開始。 |
| `close` → `call.closed`、`leave` | O/R → S → 関係者 | 通話終了は `callId` 指定。退出・ソケット消失時は関連通話をすべて終了。重複終了は無害。 |
| `ping` → `pong` | S ⇄ O/R | `requestId` を往復して S との疎通を確認。v2 の生存確認とは独立。 |
| `error` | S → 要求元 | `code` と該当する `requestId`。例は `ROOM_DENIED`、`NAME_IN_USE`、`PEER_LEFT`、`STALE_CALL`、`LIMIT_EXCEEDED`、`UNSUPPORTED_VERSION`。 |

初回の入室例。実際の Room 名と機体の対応は配備先の設定を使う。

```json
{"type":"join","requestId":"48a2928a-437c-41d3-8eb8-129030cf4a4a","room":"reception","user":"operator","role":"operator"}
```

```json
{"type":"joined","requestId":"48a2928a-437c-41d3-8eb8-129030cf4a4a","memberId":"3484c90b-2860-4144-9a49-6b188159cb58","members":[{"memberId":"699f137e-8850-4598-a97c-76de0070f226","user":"robot","role":"robot","robotId":"N2H"}],"publications":[]}
```

## 4. ブラウザ間の接続

1. Ready で `join` し、`Connection.publish()` でデータ公開と選択済みメディアの情報を登録する。入室だけでは相手へのメディア送信や v2 操作を開始しない。操作者が先に入った場合も公開一覧の更新を受け取れる。
2. Call で対象のデータとメディアの購読を一つの通話にまとめる。着信側は `call.started` から `incoming` を通知する。`incomingData()` と `incoming.dataId` に同じ `callId` を使い、Close 済みの通話への遅延着信を無視する。相互の購読開始を待ち合わせて停止しないようにする。
3. 発信方向にかかわらず O が offer を作り、R が answer を返す。O が交渉ごとに `revision` を増やし、交渉中の変更は次の 1 回にまとめる。相手の SDP 設定前に届いた ICE 候補は同じ通話・交渉分だけ上限付きで保留する。過去の通話、古い交渉、対応しない ICE 世代の候補を破棄する。
4. `iceServers: []` を使用。O が順序保証・信頼性ありの DataChannel `ninjutsu.control.v2` を 1 本だけ作成し、R は `ondatachannel` で受け取る。両端が open、受信リスナー設定済み、現在の購読が有効になってから `listening` を送る。R の受信処理はこの時点で有効にする。O では `call.ready` 前に `session.open` が発行されないよう、購読可能と送信可能を区別する。
5. `call.ready` を受けた O で既存の「接続」を有効にする。押下時に新しい `session.open` を送る。`session.ready`、能力、現在の制御状態を確認して操作を有効化する。R の制御 WSS が未接続で応答がない場合はタイムアウトを表示し、操作を溜めない。映像だけ先に届いても操作可能とは表示しない。

### 通信方式の共通化

- [LiveProvider](../../src/session/transport.ts) に沿って `src/adapters/lan/` を追加する。`auth: 'none'` は SkyWay の App ID・キーを要求しない意味。LAN の接続設定と機体登録は LAN 側で扱う。[prepare](../../src/app/prepare.ts) は Ready ごとに選択した Provider だけを初期化する。
- [RoomAdapter / Connection](../../src/session/room.ts) の入室、参加者、公開一覧、購読、通知、統計、退出を実装する。`renew` は不要。`subscribe` の解放処理でリスナーと受信トラックを片付ける。`MediaPort` が提供する送信元はアプリが所有し、通話終了時に他の通話のトラックまで停止しない。
- `Connection.write(line)` には宛先引数がない。LAN では v2 の `to` を読み、O 側は機体 ID → R、R 側は操作者 ID → O の現行通話を一意に解決する。未確定、重複、切断中は送信失敗とする。別の通話に一斉送信しない。受信側でも実際の相手、Room、宛先、購読世代、v2 セッションを [V2Client](../../src/protocol/v2/client.ts) で照合する。
- v2 JSON は 1 件 1 メッセージ、UTF-8 で最大 32,768 バイト。LAN アダプターは本文や `id, seq, timestamp, ttlMs` を変更しない。`bufferedAmount` が上限を超えた場合は古いシーンの蓄積を避け、指令は送信失敗として扱う。復旧後の再送は禁止。実装上は送信待ちが 65,536 バイトを超えた場合に失敗させる。
- `getStats()` による既存の [通信統計](../../src/adapters/webrtc/stats.ts) に接続する。相手別に選択経路、RTT、バイト数、パケット損失、映像 FPS を確認できるようにする。

### 映像・音声と 3DViewer

- カメラ、マイク、画面共有は既存の [MediaSources](../../src/media/sources.ts) を使用。SDP の `mid` と公開 ID で `ontrack` と公開情報を対応付ける。到着順や `track.kind` だけで複数のカメラを区別しない。新しい公開には新しい ID を発行する。
- Unity は対象ウィンドウの照合に成功した場合だけ `camera-0` として配信。対象外の画面や終了したウィンドウを自動で別の画面に切り替えない。画面共有の許可操作と Room の操作承認は別に扱う。
- [3DViewer](../THREE_VIEWER.md) の人物カプセル、機体、環境物体、映像投影の ON/OFF、視線選択、手動操作を共用する。R が通知する `view.publicationId` と O の受信映像を一致させる。実センサーでは従来のカメラ ID、画角、姿勢、時刻の照合を維持する。映像停止・公開交代・同期切れで古い投影からのクリックを無効化する。
- 人物・物体・機体の状態は `scene.update`、映像は WebRTC の映像トラックを使う。S や DataChannel に画像を追加しない。ブラウザから ROS 2 へ映像が必要な場合だけ既存の映像 WSS と GStreamer を使う。

## 5. 切断・再接続

| 事象 | 処理 |
| --- | --- |
| Close、相手退出、データ購読終了 | 対象だけの入力・転送を止め、通話と購読を破棄。他の相手の通話は継続する。 |
| DataChannel 断、ICE 失敗 | 当該通話を操作不可にし、相手に終了を通知。映像や操作を別の相手へ振り替えない。 |
| S との WSS 中断・サーバー停止 | P2P が生きていても中断検知時に全通話の操作を止める。再入室時は新しい参加 ID を発行し、古い公開・着信を無効化する。 |
| R の制御 WSS 断 | R 配下の全 v2 セッションを無効化。新しい WSS に古い通話を引き継がない。接続復旧後に再 Call する。 |
| 映像のみ停止 | 操作通信と分けて表示し、映像に依存する視線選択を止める。 |
| 期限切れ、時刻異常 | 既存の v2 判定に従う。結果未着の動作は「結果不明」とし、自動でやり直さない。 |

R は転送を停止したうえで、可能なら制御 WSS から `bridge.detached` を送る。条件と理由は [v2 仕様 3.1](../protocol/v2/SPEC.md) に従う。1 秒周期の `session.heartbeat` と 3 秒の生存期限を維持し、S の ping/pong で代用しない。通信終了だけで実行中の動作や姿勢の復帰を保証しない。

シグナリングが無通知で途絶えた場合にも中断を検知するため、S とブラウザ間でアプリケーションの `ping` と `pong` を交換する。既定の確認間隔は 1 秒。S は最終応答から 3.5 秒超、ブラウザは最終受信から 4.5 秒超で切断を検知する。v2 の 3 秒の生存期限は独立して適用する。

S への一時的な接続失敗は待ち時間を増やして再試行する。手動退出・設定不正では停止。R は自動再入室し着信待ちに戻る。O は再入室後に相手を確認して再 Call する。通話を作り直すたびに `callId`、購読世代、`sessionId`、`roomControlId` を更新する。以前の選択、継続入力、操作列の残りを再生しない。保存済み動作は現在の環境のカタログで再解決する。

## 6. 閉域配備と運用条件

- **ネットワーク**　固定アドレスまたは LAN 内で解決できるホスト名を使う。S の HTTPS/WSS 用 TCP と端末間の WebRTC 通信を許可する。Wi-Fi の端末分離、ファイアウォール、ホスト候補の名前解決により直接接続できない場合は、シグナリング成功と ICE 失敗を区別して表示する。外部サービスへの自動退避は行わない。[WebRTC](https://www.w3.org/TR/webrtc/)・[ICE](https://www.rfc-editor.org/rfc/rfc8445.html)
- **証明書**　LAN の実際の接続名または IP を SAN に含めた証明書を使う。管理者が端末へ発行元の信頼を事前配布する。秘密鍵、機体登録情報、起動用設定は配信ルートと Git の外に置く。証明書検証の無効化を前提にしない。[Secure Contexts](https://www.w3.org/TR/secure-contexts/)・[Media Capture](https://www.w3.org/TR/mediacapture-streams/)
- **時刻**　LAN 内 NTP 等で操作者、ロボット PC、WSL の時刻を合わせる。v2 の許容差 100 ms を起動時と運用中に確認する。時刻が未確認のまま `v2_clock_verified` を有効にしない。
- **公開範囲**　S は許可された配布ファイルのみを返し、シグナリングの Origin を配布元と許可された R のローカル Origin に限定する。機体登録には配布先ごとの登録情報を使用する。接続数・メッセージ長・頻度・未完了交渉の時間に制限を置く。ログには段階、結果コード、件数を残し、鍵、SDP、ICE 候補、操作本文、人物データを記録しない。
- **オフライン起動**　JS、CSS、Three.js、画像、ボタン定義、サーバーの実行依存を事前に用意する。現地で npm レジストリ、GitHub Pages、CDN、外部 DNS、外部時刻源を必要としない。Origin が変わるとブラウザ保存済み設定も分かれるため、お気に入りと画角設定は配布先ごとに確認する。
- **切り戻し**　Close → 退出 → LAN 用プロセス停止後、両端を既存の SkyWay 起動方法に戻す。両モードで同じ機体に同時に制御 WSS を開かない。SkyWay が利用できない現場では停止状態を維持する。
