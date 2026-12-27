# 影分身と TeleExistence_ROS2 の通信プロトコル v2

**2.0-draft.1　設計案**　[実装計画](IMPLEMENTATION_PLAN.md) ・ [JSON Schema](schema.json) ・ [通信例](examples.json)

操作者が MH1 の「うなずき」を一度押すと、許可された MH1 にだけ指令が一度届き、操作者に送信結果が返る。通話を切った後に届いた操作は実行しない。この往復を最初の受入単位とする。既存の v1 は移行が完了するまで独立して使用できる。

対象は `ninjutsu` の操作者ブラウザ・ロボット側ブラウザ、`TeleExistence_ROS2` の制御と映像受信。**WorldTracker は変更しない。** 本書は新しい通信規約を定める。実装は v1 を既定として v2 を明示的に選択できる。[起動手順と模擬試験の結果](RUNBOOK.md)を参照。実機の受入は未実施。

| 読みたいこと | 参照先 |
| --- | --- |
| 接続相手とメッセージ形式 | [経路](#paths) ・ [共通形式](#wire) |
| 通話、操作許可、失効 | [セッションと操作権](#session) ・ [期限と重複](#timing) |
| 動作、応答、表示 | [操作](#commands) ・ [結果](#results) ・ [状態と対話](#state) |
| カメラと ROS 2 | [映像](#media) ・ [既存インターフェース](#ros) |

<a id="paths"></a>
## 1. 通信経路と互換性

`O` は操作者ブラウザ、`R` はロボット側ブラウザ、`G` は ROS 2 の Gateway・Controller・Adapter の総称、`M` は C++ 映像受信ノードとする。

```text
O  ⇄  SkyWay DataStream / ローカル試験用通信  ⇄  R  ⇄  制御 WSS  ⇄  G
                                                 └── 映像 WSS  ⇄  M → GStreamer → ROS 2 画像
G → 既存の miracle_send_command → MiracleHuman
G ← 既存の人物・機体状態、既存 vision の統合結果
```

- v2 の制御は O と G で一つの JSON を共有する。R は通話相手、宛先、方向、権限を照合した上で同一の UTF-8 テキストを転送し、`id`、`seq`、`timestamp` を再発行しない。v1 の文字列 `body` への変換も行わない。R 自身が発行できる制御通知は `bridge.detached` だけ。
- v1 は旧経路 `/`、制御本文と映像バイナリの既存仕様をそのまま維持する。v2 は制御 `/v2/control`、映像 `/v2/media` を使用する。WSS サブプロトコルはそれぞれ `teleexistence.control.v2` と `teleexistence.media.v2`。例として同一端末で制御 8000、映像 8100 以降を使う。ポートは配備設定に従う。
- 新版は明示設定で有効化する。相手とロボット側の両方で v2 を選び、WSS の合意と `session.ready` の受信を確認する。パス、サブプロトコル、`v` が不一致ならその接続の操作を禁止する。動作要求を v1 で再送しない。旧操作者との混在試験は v1 を選択する。1機体の制御経路、1カメラの画像発行元は各1つとする。
- `to` は論理宛先。現在の `RoomAdapter.write(line)` は同じ公開データを複数の購読者に渡し得る。各受信側で配送前に宛先を判定する。`controlId` は世代の照合用で、これを知るだけでは操作できない。個別宛てであっても受信者限定の秘匿を保証しない。回答本文等を他の購読者に開示できない配備では、参加者を制限した別室または個別配送を使う。
- v2 はロボット側アプリを信頼する構成を前提とする。R は参加者の認証済みの対応表と実際の購読元を確認し、G は設定した機体・Room・許可済み R との接続だけを受ける。初期配備では制御・映像ともループバック上の WSS、許可 Origin の完全一致、ローカルの明示許可を併用する。表示名、自己申告の ID、Origin だけで本人確認しない。対応が確定できない端末では実機操作を無効にする。

<a id="wire"></a>
## 2. 共通形式

1メッセージに JSON オブジェクトを1個だけ入れる。制御と映像開始時のテキストは UTF-8 で最大 32,768 バイト。BOM、重複キー、非有限数、未知キー、未定義の型、バイナリの制御入力を拒否する。JSON のキー順と空白は任意。サイズ・重複キーの検査は通常の JSON デコードで情報を失う前に行う。

フィールドの型、許容値、必須条件は [schema.json](schema.json) の Draft 7 定義に従い、方向、状態遷移、時刻、既知 ID の照合は本書に従う。片方を満たさない場合も実行しない。

| 項目 | 意味と制約 |
| --- | --- |
| `v`、`type` | 数値 2、メッセージ種別。大文字・小文字を区別する。 |
| `id` | 送信元で一度だけ生成する小文字の UUID v4。各応答も固有の ID を持つ。 |
| `from`、`to` | O→G は `operatorId → robotId`、G→O は逆。`*`、空、同一 ID を禁止。`bridge` はロボット側の予約名。 |
| `room`、`memberId` | 制御では必須。論理 Room ID と、実際にデータを公開する側の参加 ID。O→G は O の ID、G→O は中継する R の ID。表示名と別に扱う。映像 WSS は両項目を持たない。 |
| `sessionId` | O が機体ごとの新しい通話で生成する UUID v4。G が承認して初めて有効。映像 WSS は `streamId` と同値とする。 |
| `seq` | 1から始まる安全な整数。制御は `(sessionId, from)` ごと、映像は接続・方向ごとに単調増加。 |
| `timestamp`、`ttlMs` | 生成時の Unix 時刻と有効期間。ともに整数ミリ秒。中継・待ち行列で期限を延ばさない。 |
| `controlId` | G が付与した操作権の UUID。更新、返却、動作、回答、取消の要求に必須。付与・失効通知では `payload.controlId` を使う。 |
| `replyTo` | 元の `id`。応答、質問への回答、取消などに必須。別セッションの要求とは結び付けない。 |
| `payload` | 種別ごとのオブジェクト。空の場合も `{}` を送る。任意の Unity 指令、WM 名、スクリプトを通さない。 |

論理 ID は英数字または下線で始まる最大96文字の識別子で、以降に `.`、`:`、`-` も使える。表示用ラベルと発話内容は Unicode で扱う。SDK やカメラ固有の識別子をそのまま使えない場合、R がセッション内で重複しない対応表を持つ。

### うなずき要求と送信結果

[通信例の trace](examples.json) の10通目と12通目を示す。実際には途中で `accepted` が返る。例の時刻と UUID は固定の試験値。

```json
{
  "v": 2,
  "id": "00000000-0000-4000-8000-000000000010",
  "type": "gesture.play",
  "from": "op01",
  "to": "MH1",
  "room": "demo",
  "memberId": "member-op",
  "sessionId": "00000000-0000-4000-8000-000000000100",
  "seq": 4,
  "timestamp": 1800000000100,
  "ttlMs": 500,
  "controlId": "00000000-0000-4000-8000-000000000101",
  "payload": {
    "name": "nod"
  }
}
```

```json
{
  "v": 2,
  "id": "00000000-0000-4000-8000-000000000012",
  "type": "command.result",
  "from": "MH1",
  "to": "op01",
  "room": "demo",
  "memberId": "member-robot",
  "sessionId": "00000000-0000-4000-8000-000000000100",
  "seq": 8,
  "timestamp": 1800000000120,
  "ttlMs": 500,
  "replyTo": "00000000-0000-4000-8000-000000000010",
  "payload": {
    "status": "sent",
    "code": "OK",
    "sentCount": 1,
    "failedIndex": -1
  }
}
```

<a id="session"></a>
## 3. セッションと操作権

```mermaid
sequenceDiagram
    participant O as 操作者
    participant R as ロボット側ブラウザ
    participant G as TeleExistence_ROS2
    participant W as 既存WorldTracker
    O->>R: session.open
    R->>G: 購読元を照合して転送
    G-->>R: session.ready / robot.capabilities / state.snapshot
    R-->>O: 指定した操作者に配送
    O->>R: control.acquire
    R->>G: control.acquire
    Note over G: ローカルで対象と要求IDを確認し許可
    G-->>R: control.granted
    R-->>O: control.granted
    O->>R: gesture.play
    R->>G: gesture.play
    G-->>R: command.result accepted
    R-->>O: command.result accepted
    G->>W: StringCommand 1要求
    W-->>G: OK
    G-->>R: command.result sent
    R-->>O: command.result sent
    R->>G: bridge.detached
    Note over G: 操作権失効・未送信分破棄
```

### 3.1 通話とローカル接続

1. 1機体につき R から G へ1本の制御 WSS を張る。異なる操作者の通話を `sessionId` で分ける。R は O の `session.open{robotMemberId, resumeOf?}` で `robotMemberId` と R 自身の参加 ID、`memberId` と受信元、`from` と許可された操作者、`to` と担当機体を突合する。別人の要求や誤った機体宛ては状態変更前に破棄する。
2. R は通話と購読世代を固定し、G は操作元、機体、Room、双方の参加 ID、`sessionId`、受信 WSS 世代を固定する。復旧した WSS に古い通話を移さない。G は `session.ready{heartbeatMs, timeoutMs, dryRun}` を `open` への返信として送信し、続けて能力と現在状態を返す。初期状態は閲覧のみ。
3. O は初回を直ちに送信し、以降は1秒ごとに `session.heartbeat` を送信する。G は `session.alive` に `replyTo` を付ける。R は代理で生存通知を作らない。初回は `ready` から、以降は最後の新しい通知から3秒で失効する。O も応答断で操作 UI を無効にする。WSS の ping は通話の生存証明に使わない。
4. O または G の `session.close{code}` はその通話だけを閉じる。R は明示 Close、退出、シグナリング中断、購読終了、世代交代を検知したら転送を先に止め、ローカル WSS で `bridge.detached{operatorMemberId, reason}` を G へ送る。`reason` は `close / left / suspended / ended / replaced`。`from=bridge`、`to=robotId`、`memberId` は R 自身。Room 由来のこの型は必ず破棄する。二重通知は無害とする。
5. R は中断検知時点、G は通知受理または生存期限到達時点で操作を停止する。復旧は新しい `session.open` とする。任意の `resumeOf` は旧セッションの追跡用で、操作権や要求を復元しない。R–G の WSS 断、G 再起動ではその接続に属する全通話を無効化する。古い Close が新しい通話を閉じないよう全組を照合する。

### 3.2 操作権の遷移

G の Controller が1機体について1人だけに操作権を与える。各時間は初期の提案値で、実測後に両端で合わせる。`leaseMs` は応答生成時点での残り時間。O は遅延分を差し引き、確認できない場合は操作を停止する。

| 要求・通知 | 条件と処理 |
| --- | --- |
| O→G `control.acquire` | 接続確定後に限る。競合時は `control.denied(BUSY)`。未決要求は機体ごとに1件、受理から10秒で失効。ローカル操作者が申請者・機体・通話・要求 ID を指定して許可する。 |
| G→O `control.granted` | `replyTo` で申請を特定し、新しい `controlId` と `leaseMs` を返す。例は5秒。G はローカル許可の上限を30秒とし、期限の短い方を使用する。 |
| O→G `control.renew` | 例では2秒ごと。現所有者と有効な権限の照合後に、同一 ID の `control.granted` を返す。上限を超えて延長しない。期限、切断、拒否時は再申請と再許可が必要。 |
| G→O `control.denied` | 申請・更新拒否。元の要求 ID と理由を返す。別操作者からの失敗で現在の所有者を解除しない。 |
| O→G `control.release`、G→O `control.revoked` | 返却では元の ID に応答し、ローカル解除・期限・機体異常では自発通知する。配信できなくても G は失効を完了する。 |

失効処理は許可世代の更新、未送信分・継続操作・手動保持・選択・対話の解除、状態の再配信を行う。各 ROS サービス呼出直前にも権限と期限を確認する。既に要求済みの行や機体の動作は取り消せない。`release`、モード変更、WSS 切断には機体の非常停止機能を持たせない。

<a id="timing"></a>
## 4. 期限、順序、重複

- 初期値は単発操作 500 ms、連続更新 200 ms、接続・状態・結果 3,000 ms。`ttlMs` は 1〜30,000。動作は種類別の上限を適用し、操作権と入力期限の短い方で打ち切る。期限切れの応答・描画で画面を更新しない。受理済みの申請待ち時間や対話の回答期限は各機能の別タイマーで管理する。
- 操作端末と G の UTC 時計差の許容上限を `ε` とする。初期案は100 ms。配備時・稼働時に上限を確認できる環境で操作を有効化する。単純な片道遅延の推定で時計差を決めない。差が不明、時計の飛びを検出、または `timestamp > nowUtc + ε` なら新しい動作を `CLOCK_UNCERTAIN` で拒否する。時刻不確実時も正しい所有者による解除と切断処理を妨げない。
- G は `残り = min(ttlMs, 種類別上限) − max(0, nowUtc − timestamp + ε)` を計算する。0以下は `EXPIRED`。以降は G の単調時計による期限に変換し、ROS 2 内の待ち時間も差し引く。例として時計差上限100 ms、表示上の経過400 ms、TTL 500 ms なら送らない。R で時刻を更新してはならない。
- 経路・本人・セッションを照合してから、`(sessionId, from, id)` を確認する。同一 ID・同一内容は保存した最新応答を返すだけとし、再実行しない。未決要求も重複登録しない。内容が異なる場合は `ID_CONFLICT`。受理処理を非同期に渡す前に ID を予約する。比較対象はデコード後の全フィールド。
- 別 ID で過去の `seq` 以下なら `REPLAY`。番号の欠落は待たず、次の新しい入力で進める。受信済み最大番号は通話終了まで保持する。応答は直近60秒を上限に有限件保存する。再照会に応じる場合は新しい応答 ID・連番と元の `replyTo` を使い、操作を再発行しない。遅延した付与応答で権限を再有効化しない。応答の破棄後も旧番号は実行しない。使用済み ID は通話内で再利用禁止とし、記録の容量を超える前に新規操作を止めて再接続を求める。高負荷・再接続時に操作を自動再送しない。
- 単発操作と開始・終了は順序を保つ。未送信の `update` は同一権限・同一 `dragId` の連続分だけ最新値に置換できる。開始、終了、別の単発動作をまたいで集約しない。置換された要求には `rejected/SUPERSEDED`。開始後に更新が1秒途絶えたら保持を解除し、終了済み ID の更新は無視する。待ち行列の上限に達した場合は `OVERLOAD` とし、解除・切断処理を優先する。

<a id="commands"></a>
## 5. 操作と対象

次の操作は O→G、すべて `controlId` 必須。能力一覧にない動作や現状態で実行できない対象は拒否する。フィールド名は [Schema](schema.json) に従う。

| v1 の入力 | v2 の型 | payload と動作 |
| --- | --- | --- |
| `clickevent` | `gaze.select`、`gaze.clear` | `target` の選択または明示解除。空白クリックを左上の座標へ置き換えない。 |
| `playgesture` | `gesture.play` | `name` は公開された動作名。初期例は `nod`。v1 の `nodding` との対応を設定する。 |
| `dblclickevent` | `hand.point` | `target, hand`。手形は `pointing / palmup / palmside / raisehand`。左右は機体側で決定する。 |
| `dragevent`、`dragendevent` | `hand.drag.start / update / end` | 開始は `dragId, target, hand`、更新は `dragId, target`、終了は `dragId` だけ。 |
| 左右のアナログ手操作 | `hand.analog.start / update / end` | 開始は `dragId, side, hand, x, y`、更新は `dragId, x, y`、終了は `dragId`。機体校正済みの姿勢だけ使う。 |
| `selectbehaivorevent` | `behavior.execute` | `actionId` と任意の `target`。公開済みの対象別行動か機体共通の行動かを照合する。 |
| `teleoperation_start/end` と `teleopemode` | `operation.mode.set` | `mode` は `manual / semi-auto / auto`。1要求で遷移を完了し、変更後の状態を返す。 |
| `tts=` | `speech.say` | `text` は空白のみ・制御文字を禁止し、最大512文字。TTS の引渡し先がない場合は提供しない。 |
| `optionalcommand=` の内部状態 | `emotion.set`、`interest.set` | 感情は `valence, arousal, dominance`、興味度は `value`。絶対値 −1〜1、`durationMs` は 0〜30,000。任意の WM 書込みは許可しない。 |

### 5.1 対象を一意に選ぶ

| `target.kind` | 追加項目 | ROS 2 での検証 |
| --- | --- | --- |
| `human` | `id, trackEpoch` | `id` は WorldTracker の `unique_id`。G が連続追跡ごとに発行する `trackEpoch` と併せて照合。消失・追跡元の変更・追跡停止・再起動で世代を更新し、旧対象を `STALE_TARGET` とする。 |
| `object` | `id` | 機体ごとの登録物体と照合する。例は `table`。ブラウザから任意の機体座標は受け取らない。 |
| `image` | `cameraId, streamId, x, y` | 承認済み・新鮮な同じ映像に限る。座標を登録領域や有効な認識枠と照合し、目標位置が不明なら指令を出さない。 |

O は表示中の枠から選択した対象 ID と世代を優先する。動的な枠の失効時は選択不可とする。R/G は誤った人物を近傍探索で補完しない。機体座標、TF、眼高、使用する手、動作の詳細は G が決める。

画像座標は配信元の有効映像の左上を `(0,0)`、右下を `(1,1)` とする。O で表示の余白・切り抜き・拡大・回転・鏡像を逆変換し、余白クリックを破棄する。例として 1280×720 を 800×600 に縦横比維持で収めると上下に75 px の余白が生じる。表示 `(400,300)` は `(0.5,0.5)`、`(400,50)` は送信しない。画素を参照する場合は `min(W−1, floor(x×W))`、y も同様。ドラッグ終了は画面外でも送る。

<a id="results"></a>
## 6. 受理と結果

G→O の `command.result` は `replyTo` で元の操作を参照する。許可・妥当性を満たしキューに登録した時点で `accepted`、その後に最終結果を返す。即時拒否では最終結果だけでよい。O は重複応答で表示を巻き戻さない。

| `status` | 判定 |
| --- | --- |
| `accepted` | 受理。まだ完了表示に進めない。 |
| `applied` | モード、選択解除などローカル状態の変更、または発話トピックへの引渡しが成立。発話終了は保証しない。 |
| `sent` | 対象の全行に `StringCommand.response=OK`。現在の構成で確認できる TCP 書込みの成功。 |
| `completed` | 動作完了の根拠と要求 ID の対応が取れる将来の拡張。初版の `completion=false` では発行禁止。 |
| `rejected / expired` | 権限・対象・形式や期限で不受理または残りを破棄。`dry_run` の外部出力は `rejected/DRY_RUN`、送信0件。 |
| `failed` | `NG`、サービス利用不可等の確定した失敗。 |
| `unknown` | 呼出後のタイムアウトや例外で結果不明。実行を否定できないので再送しない。 |

`code` は機械判定用の理由。`accepted / applied / sent / completed` には `OK` を使い、拒否・失敗時には対応する別のコードを返す。`sentCount` はこの要求で `OK` を確認した行の合計、`failedIndex` は最初に完了を確認できなかった行の0始まりの番号、対象行がなければ −1。例として4行中2行成功後にタイムアウトした場合は `unknown/TIMEOUT, sentCount=2, failedIndex=2`。残りを中止して当該権限を失効させる。自動追従による後続動作は最初の選択要求の集計に含めない。

複数の内部 `MotionIntent` に分かれる場合は G が全 `request_id` と元の操作 ID の対応を保持し、1要求に最終結果を1つだけ返す。最終結果が届かず通話が切れた場合は O に「結果不明」を表示する。応答先と ID を安全に特定できる通信上のエラーは `error{code}` で返信し、宛先不一致・破損入力には返信しない。拒否時に操作本文をエコーしない。

<a id="state"></a>
## 7. 能力、状態、描画、対話

| 方向・型 | 用途 |
| --- | --- |
| G→O `robot.capabilities` | 機体設定と利用可能な機能から `commands, gestures, hands, modes, cameras, speech, completion` を生成。`commands` は有効な要求の型名、`gestures` は公開用の名前。未校正のアナログ手操作や利用できない音声は表示しない。 |
| O→G `state.get` | 接続直後、復帰後、表示の不整合検出時に最新状態を要求する。操作権は不要。 |
| G→O `state.snapshot` | `mode, authority, dryRun, selected, streams` の全量。`authority` は受信者視点の `free / pending / mine / busy`。権限 ID を他の閲覧者へ配布しない。`state.get` への応答は `replyTo` 必須。 |
| G→O `overlay.update` | `cameraId, streamId, revision, regions`。各領域は `id, label, target, x, y, width, height, shape, actions`。座標は中心と全幅・全高の正規化値。`rect / ellipse` を使用し、空配列ですべて解除する。 |

`revision` は同一セッション内で能力、状態、各ストリームの描画ごとに独立した増加番号。各通知は全量置換で、新しい番号だけ反映する。同じ内容の再同期にも新しい番号を振る。`session.ready` と `state.get` の後は能力、状態、確認済みの各映像の枠を順に返す。スナップショットの `authority=mine` だけでは操作を有効にせず、現在の `control.granted` と期限も確認する。新しい購読・再接続時に古いイベントを再生しない。配信中は枠を更新し、O は最終描画の TTL 経過、世代不一致、ストリーム消失で枠を捨てる。画像の表示順を変更しても `publicationId` と映像の対応を維持する。

### 質問と回答

G は操作権のある相手に `dialog.request{description, options, timeoutMs}` を送る。初版は機体ごとに1件の選択式。`options[]` は重複しない `id` と表示用 `label` を持つ。`request` の `id` が質問 ID となる。

- O は `dialog.answer{choice, text?}` または `dialog.cancel{}` に質問 ID を `replyTo` として付け、現在の `controlId` を添える。G は質問 ID、相手、権限世代、選択肢、回答期限を照合する。
- G は回答・取消自体の結果をその要求 ID に `command.result` で返す。質問に対しては `dialog.closed` の `replyTo` に質問 ID を入れ、`answered / cancelled / timeout / disconnected` で確定する。切断相手には配信できなくても状態を破棄する。
- 遅延回答で次の質問を閉じない。`someoneanswered=` の全体配信と回答のローカル複写を廃止する。自由記入のみのフォームや任意の IC シーケンスは初版対象外。

<a id="media"></a>
## 8. 映像 WSS とカメラ識別

制御と映像は別接続のまま維持する。1本の映像 WSS に1ストリーム。制御の操作権に依存せず画像を配信できる。映像障害で他のカメラや制御 WSS を閉じない。

1. **開始準備**　R は対象トラックの新しいフレームを確認し、対応する `cameraId` と実際に公開した `publicationId` を確定する。録画・配信用の MediaRecorder は分ける。カメラ準備は WSS 接続前に行い、準備待ちを受信側のフレーム停止時間に含めない。
2. **申告**　R は映像 WSS の最初のテキストに `media.open` を送る。`from=bridge, to=robotId`、毎回新しい `sessionId=payload.streamId` を使う。この WSS では `room` と `memberId` を送らない。制御 WSS へ WebM を送らない。
3. **照合**　M は機体、待受ポートの配備表、役割、カメラ ID、同一カメラの使用中接続、対応形式、許容寸法を照合する。一致時は `media.ready{streamId,maxChunkBytes}` を `replyTo=open.id` で返す。方向は `robotId → bridge`。不一致は `media.error` と切断。破損して相手を識別できなければ切断のみ。
4. **配信**　R は `ready` を受けてから MediaRecorder を起動し、WebM ヘッダーから順序どおりバイナリで送る。制御 JSON をバイナリに混ぜない。M は `appsrc → matroskademux → decodebin → videoconvert → appsink` を直接使用。音声トラックは破棄し、画像を `bgr8` で発行する。旧 UDP プロキシ、`gscam2` は使わない。
5. **監視**　M は実際の codec・寸法・音声有無も照合する。準備応答までと `ready` 後の初回画像・連続無画像の上限はそれぞれ3秒を初期案とする。送信待ちと1メッセージは各4 MiB、復号前キューは8 MiB を初期上限とする。上限超過や不正な形式では当該配信を停止する。復号前の断片を任意に捨てない。復号後の古い画像は捨ててよい。
6. **停止・再開**　停止は当該 WSS の Close で通知。M は接続断、タイムアウト、エラー時に有効性と確認状態を破棄し、G は対象ストリームの選択・枠を消す。再接続、ソース・解像度・公開 ID の変更時は新しい `streamId` で先頭から再開する。`media.error` の配信が失敗しても失効させる。

| `media.open.payload` | 意味 |
| --- | --- |
| `cameraId, streamId, publicationId` | 固定のカメラ名、今回の配信世代、通話に公開した映像の識別子。R が対応を保つ。 |
| `role, trackId` | `robot_camera / operator_camera / shared_screen`。`trackId` は表示互換用。−1 は共有画面だけに使う。操作者映像・共有画面を来訪者の追跡に使わない。 |
| `container, codec, audio` | `webm`、`vp8 / vp9`、`none / opus`。MIME と受信データの整合を確認する。 |
| `width, height, fps` | 符号化する映像の画素寸法と公称 FPS。可変フレーム間隔を許容する。 |

`cameraId=front` の設定例は `camera_0`、`frame_id=camera`、受信ポート8100。ROS トピックとフレームはローカル設定から決める。M の診断に `cameraId, streamId, publicationId, trackId, generation` と解像度・鮮度を加える。G は配信世代と確認状態を `state.snapshot.streams` に反映し、O は公開 ID と受信した映像を対応付ける。M の復号成功だけでは自動枠を許可しない。現在の `cameraId` と `streamId` を指定した確認を必要とする。初版の1台構成では、確認要求発行から処理までに配信が切り替わった場合も拒否できるよう、既存 `confirm_camera` を本システム内で世代指定可能に拡張する。許可には現場での照合、画像と人物の時刻・フレームの整合、追跡の有効性を必要とする。

<a id="ros"></a>
## 9. ROS 2 の変更境界

| 接続先 | 維持する契約 |
| --- | --- |
| WorldTracker の制御 | `/<robot_id>/miracle_send_command`、`external_connection_interfaces/srv/StringCommand`。1行1要求。Adapter だけが動作名と Unity 指令を組み立てる。 |
| 人物・機体状態 | `/integrated_human_data` の `human_msgs/msg/HumanList`、`/<robot_id>/miracle_out` または `robot_out` の `robot_msgs/msg/Robot`、既存の警告・エラーを購読。 |
| 画像と認識 | `/<robot_id>/camera_0/image_raw` 等の既存設定、`vision` の投影・統合ノードと `vision_integrated_human_data_with_image` を維持。新しい識別情報は本システムの `status` と内部メッセージに持つ。 |
| ローカルの操作権 | v2 は申請を特定できる承認サービスを `teleexistence_interfaces` に追加する。既存 `set_enabled(false)` で全体解除を維持し、v2 で `true` のみを受けても権限は発行しない。 |
| 送信結果 | 既存の `OperationEvent → MotionIntent → DispatchResult` に必要な相関情報を TeleExistence_ROS2 内で補う。ブラウザに ROS 型、任意のサービス名、機体の IP や内部指令を公開しない。 |

WorldTracker のソース、設定、launch、型、サービス、Unity 側の通信形式は変更しない。操作権を持たない他の ROS クライアントを本プロトコルだけで遮断することはできない。配備前に既存の制御元と停止手段を確認する。

## 10. 試験データと改訂

[examples.json](examples.json) の `trace` は許可・うなずき・返却までの正常な通話、`mediaTrace` は映像の開始往復。固定時計と模擬ローカル承認、模擬 TCP 受信を使う。`catalog` は個別の正しい形式の見本で、一連の操作として再生しない。`invalid` は構造上拒否する例。時刻・世代・誤宛先など形式上正しい異常入力は[実装計画の状態試験](IMPLEMENTATION_PLAN.md#tests)で別に検証する。

正本は `ninjutsu/docs/protocol/v2/`。`TeleExistence_ROS2/docs/protocol/v2/` に同一版の仕様・計画・Schema・通信例を同梱する。片側だけの独自拡張を禁止する。改訂時は4ファイルを同時に照合し、版番号と双方の対応コミットをリリース記録に残す。実装済みの v2 と解釈が両立しない変更には新しいメジャー版を割り当てる。
