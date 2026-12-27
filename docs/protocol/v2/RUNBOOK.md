# 通信 v2 の起動と検証

[共通仕様](SPEC.md) ・ [実装計画と受入項目](IMPLEMENTATION_PLAN.md#tests)

## 現在の範囲

両リポジトリの既定は制御・映像とも v1。v2 は明示選択で、接続失敗時の自動降格や操作の再送は行わない。ROS 2 は `dry_run:=true`、操作権なし、カメラ未確認で起動する。WorldTracker は既存のインストール済みパッケージを利用する。画像はブラウザから TLS で C++ 受信器へ直接渡し、GStreamer で復号する。

| 工程 | 実装と確認状況 |
| --- | --- |
| V2-0 | 変更前の比較基準は ninjutsu `1928613`、TeleExistence_ROS2 `de5e608`。v1 互換70件・単体122件・ブラウザ50件、ROS 2 単体28件と模擬5系統。旧データを維持。 |
| V2-1 | 40型の JSON Schema。共通正常47例・異常13例、重複キー・長さ・版の検査。制御は Ajv と Python jsonschema、映像の受信は C++ JsonCpp。 |
| V2-2 | 1機体1所有者。Room、機体、参加者、購読世代、通話、WSS、申請と許可 ID を照合。未承認、競合、古い許可、再接続、時計未確認、通知欠落を試験。 |
| V2-3 | Windows のブラウザ2画面 → ローカル WebRTC → WSL の WSS → ROS 2 → 既存の MiracleHuman 制御サービス → 模擬 TCP 受信器。うなずき1行と `sent` 表示、通話終了時の失効を確認。2機体の宛先分離は配送単体試験、異なる宛先と2人の競合は TLS 結合試験で確認。 |
| V2-4 | VP8/VP9 と Opus 有無、分割、2ポート同時、再接続、誤申告、早過ぎるバイナリを試験。上記ブラウザ結合でも制御と同時に 640×360 の `bgr8` を受信。 |
| V2-5 | 能力に応じた操作、人物世代・映像の照合、対話 ID、手とドラッグ、感情・興味度、発話の経路を実装。追跡 ID 3 の選択、人物入替え、古い枠・回答、余白と画面外の終了を試験。実機ごとの手形・姿勢・発話機器は未検証。 |
| V2-6 | ローカルの模擬受入まで。実 SkyWay、実 Unity、実機への出力、実機2台の同時操作、長時間負荷と遅延分布、配備先での切り戻しは未実施。 |

## 1. ROS 2 の設定

Humble で既存の WorldTracker を読み込んだ独立ワークスペースに TeleExistence_ROS2 を置く。`docs/RUNBOOK.md` の依存に `python3-jsonschema` と `libjsoncpp-dev` が含まれる。`teleexistence_interfaces` はリポジトリ直下の `docs/protocol/v2/schema.json` をインストールするため、4パッケージを同じリポジトリからビルドする。

```bash
source /opt/ros/humble/setup.bash
source ~/ros2_ws/install/local_setup.bash
cd ~/te_ws
repo=src/TeleExistence_ROS2
packages=(teleexistence_interfaces teleexistence browser_media_bridge teleexistence_bringup)
colcon build --base-paths "$repo" --packages-select "${packages[@]}"
source install/local_setup.bash
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=187
```

試験には未使用のドメインを使う。以下は `teleexistence/config/example.yaml` と `browser_media_bridge/config/cameras.yaml` をコピーして使う例。`TEST_MH`、`demo`、`operator`、`robot`、`front` を両端で合わせる。`origins` には利用するページの正確な Origin を両方に指定する。証明書は接続先のホストに有効で、ブラウザが信頼できるものを使う。`CERT`、`KEY`、`CFG`、`CAMERAS` は各ファイルの絶対パスとする。

- 制御は `v2_room`、`v2_operators`（省略時は `operator_id` のみ）、`v2_camera_id` を設定する。`allow_undirected` は v2 では使わない。時計の UTC 差が各端末間で100 ms以内と確認できる場合に限り `v2_clock_verified: true` とする。既定の false では閲覧のみ。ローカル時計の飛びを検出すると再起動・再確認まで許可を停止する。端末間の同期監視は配備側で必要。
- 映像は `camera_id: front`、`name: camera_0`、`track: 0`、`port: 8100`。追加カメラは固定 ID・ポートを分ける。認識・選択連携は制御設定の主カメラ1台。操作者側の映像は `operator_0` 等の別設定とし人物選択に使わない。画面共有の v2 映像転送は対象外。
- v2 の待受はループバックに限定する。ROS グラフには信頼できるローカルプロセスだけを参加させる。明示承認前に許可済みの相手と実際の参加 ID を別途照合する。表示名の許可リストは認証の代わりにならない。共有 DataStream の `to` は論理宛先で、他の購読者から内容を隠す機能はない。

```bash
# 同じ環境の別端末で一つずつ起動
ros2 launch teleexistence_bringup teleoperation.launch.py control_protocol:=v2 \
  config:="$CFG" cert:="$CERT" key:="$KEY" dry_run:=true
ros2 launch browser_media_bridge video.launch.py media_protocol:=v2 \
  cameras:="$CAMERAS" cert:="$CERT" key:="$KEY"
```

人物認識も使う場合は2行目の映像起動を `ros2 launch teleexistence_bringup teleoperation_vision.launch.py media_protocol:=v2 config:="$CFG" cameras:="$CAMERAS" cert:="$CERT" key:="$KEY" recognizer:=external` に置き換える。画像発行元を二重に起動しない。

## 2. ブラウザとローカル承認

ninjutsu で `npm ci`、`npm run build`。試験用ページの URL 末尾は次のように指定する。API キーを URL に含めない。左側の `robot` は通話相手名、`TEST_MH` は ROS 2 機体 ID。複数の場合は `robots=robot%3DTEST_MH;robot2%3DMH2` とする。

```text
kagebunshin.html?myroomid=demo&myuserid=operator&remoteuserid=robot&controlProtocol=v2&robots=robot%3DTEST_MH&teleopemode=true
kagebunshin.html#robot?myroomid=demo&myuserid=robot&remoteuserid=operator&controlProtocol=v2&robotId=TEST_MH&operators=operator&mediaProtocol=v2&cameraIds=front&streaming2local=true
```

1. ロボット側の制御 WebSocket に接続してから、双方の Call を確立する。制御の既定は `wss://127.0.0.1:8000/v2/control`。操作者の機体行で「接続」→「操作権を申請」。v1 の自由形式の指令は転送しない。
2. 管理者は申請から10秒以内に `v2/pending` の4項目と実際の相手を照合し、次の山括弧を現在の値に置き換えて承認する。承認上限は30秒。許可は最長5秒ごとに区切り、ブラウザが2秒ごとに更新する。1秒ごとの生存通知が3秒途絶えると失効する。

```bash
ros2 topic echo /TEST_MH/teleexistence/v2/pending --once
ros2 service call /TEST_MH/teleexistence/authorize_control teleexistence_interfaces/srv/AuthorizeControl \
  "{session_id: '<session_id>', operator_id: 'operator', member_id: '<member_id>', acquire_id: '<acquire_id>', allow: true, max_duration_ms: 30000}"
ros2 service call /TEST_MH/teleexistence/set_enabled std_srvs/srv/SetBool "{data: false}"
```

3. 最後の `set_enabled(false)` は試験後のローカル解除用。`true` で v2 の承認を迂回できない。`nod` の結果は既定の模擬設定では `rejected / DRY_RUN`、模擬 TCP に送信できた場合は `sent / OK`。`sent` は TCP 書込み成功まで。`applied` はモード変更や時間指定の感情変化の登録等、ローカルに適用した結果。既に送信した動作の終了・取消や機体の非常停止を保証しない。
4. 「Start Streaming」で選択カメラを送る。映像 WSS は `/v2/media`。`cameraIds=front;left` は公開トラック番号0、1の順で、ポートはローカル開始番号＋トラック番号。映像の表示順とは独立。配信を再開したら診断の `publicationId`、`streamId`、カメラと実際の画像を再照合する。

```bash
ros2 topic echo /TEST_MH/camera_0/status --once
ros2 service call /TEST_MH/teleexistence/confirm_camera_v2 teleexistence_interfaces/srv/ConfirmCamera \
  "{camera_id: 'front', stream_id: '<streamId>', confirmed: true}"
```

選択は公開 ID・配信 ID・有効な枠が一致した映像で行う。現状の座標変換は通常の縦横比維持表示に対応する。別途鏡像・回転・切り抜きを加えた映像での選択は未検証。配信が止まった場合は新しい ID で再開する。

## 3. 模擬試験を再現する

実機と分離した空の ROS ドメインで、各試験を順番に実行する。v2 の制御プローブは一時的な機体名・ポート・証明書、ローカルの模擬 TCP 受信器だけを使う。既存の比較試験は[実装計画](IMPLEMENTATION_PLAN.md#tests)を参照。

```bash
colcon test --base-paths "$repo" --packages-select "${packages[@]}" --return-code-on-test-failure
colcon test-result --verbose
python3 "$repo/tools/control_v2_probe.py"
python3 "$repo/tools/video_probe.py" --v2
```

ninjutsu で `npm test` と `npm run test:e2e` を実行。さらに両リポジトリをつなぐ場合は、上の環境で `python3 -u "$repo/tools/control_v2_probe.py" --browser` を起動する。`BROWSER_FIXTURE` に続く4項目を空白区切りで下の環境変数に設定し、100秒以内にテストを開始する。ブラウザ側は Playwright のローカルサーバー `http://127.0.0.1:4193` と専用 WebRTC 接続を使う。SkyWay の Room とシグナリングはローカルの試験用実装に置き換え、WSS は実際の ROS 2 ノードにつなぐ。テスト専用コンテキストで一時証明書を許可する。模擬機体の申請を1件だけ自動承認するのはこの試験プロセス内に限る。

```powershell
npm run build
$env:NINJUTSU_V2_LOOPBACK = '<制御ポート> <映像ポート> <TEST_MH_から始まる機体名> <trial_から始まるRoom>'
npx playwright test -g 'v2 ROS loopback'
Remove-Item Env:NINJUTSU_V2_LOOPBACK
```

ブラウザ側の合格と ROS 2 側の `V2 BROWSER PASS` を両方確認する。運用切替は[段階導入・復旧](IMPLEMENTATION_PLAN.md#rollout)に従う。v1 に戻す場合は権限を解除し、v2 のブラウザ配信と受信ノードを終了してから、両端の版指定を v1 にそろえて再起動する。
