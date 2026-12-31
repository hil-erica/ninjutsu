# 通信 v2 の起動と検証

[共通仕様](SPEC.md) ・ [実装計画と受入項目](IMPLEMENTATION_PLAN.md#tests)

**V2-12〜16　Room共有・人物再生・視線操作**　[設定・通信・検証結果](GAZE.md#plan)．ROS 2 で `v2_access: room`，ロボット側ブラウザで `operators=*` を指定すると，同じ Room で通話した全員が申請なしで操作できる．この構成では第 2 節の手動承認は不要．

## 基本構成

| 起動方法 | 既定と v2 で接続するための指定 |
| --- | --- |
| [通常の SkyWay](../../../src/config/launch.ts) | 制御・映像とも v1．制御する両端で `controlProtocol=v2`，映像を ROS 2 に送る側で `mediaProtocol=v2` を指定する |
| [LAN 直接接続](../../lan/01_RUNBOOK.md) | 制御・映像とも v2．v1 は指定できない |
| ROS 2 の一括起動 | `receivers.launch.py` は v2．設定の検査と待受の開始を分ける |
| ROS 2 の個別起動 | 制御・映像とも v1．[第 1 節](#individual)の例で経路ごとに v2 を指定する |

接続失敗時の自動降格や操作の再送は行わない．WorldTracker は既存のインストール済みパッケージを利用する．画像はブラウザから TLS で C++ 受信器へ直接渡し，GStreamer で復号する．

### 接続後に「操作可能」になるまで

```mermaid
flowchart TD
    A["通話と WSS 確立"] --> B["操作設定で接続"]
    B --> C{"session.ready"}
    C -->|"roomControlId あり"| D["Room 共有"]
    C -->|"roomControlId なし"| E["閲覧のみ（手動承認）"]
    D --> F["操作可能"]
    E --> G["操作権を申請"]
    G -->|"control.granted"| F
    G -->|"拒否・期限切れ"| H["指令を送れない"]
```

*図1　「接続」を押した後の分岐．[Room 共有の画面例](../../01_USER_GUIDE.md#connect)では `roomControlId` が返る．手動承認の試験は第 2 節に従う．*

WSS は制御用の WebSocket を指す．「接続中」のままなら，ロボット側の制御 WebSocket と Room・機体の対応を確認する．「操作可能」でも `DRY RUN` では実機への出力を行わない．画面での結果の読み方は[操作マニュアルの確認表](../../01_USER_GUIDE.md#help)を参照する．

### V2-0～6 の検証記録

| 工程 | 実装と確認状況 |
| --- | --- |
| V2-0 | 変更前の比較基準は ninjutsu `1928613`，TeleExistence_ROS2 `de5e608`．v1 互換70件・単体122件・ブラウザ50件，ROS 2 単体28件と模擬5系統．旧データを維持． |
| V2-1 | 44型の JSON Schema．従来の正常47例に一覧の19例を追加．構造異常17例，重複キー・長さ・版の検査．制御は Ajv と Python jsonschema，映像の受信は C++ JsonCpp． |
| V2-2 | 1機体1所有者．Room，機体，参加者，購読世代，通話，WSS，申請と許可 ID を照合．未承認，競合，古い許可，再接続，時計未確認，通知欠落を試験． |
| V2-3 | Windows のブラウザ2画面 → ローカル WebRTC → WSL の WSS → ROS 2 → 既存の MiracleHuman 制御サービス → 模擬 TCP 受信器．うなずき1行と `sent` 表示，通話終了時の失効を確認．2機体の宛先分離は配送単体試験，異なる宛先と2人の競合は TLS 結合試験で確認． |
| V2-4 | VP8/VP9 と Opus 有無，分割，2ポート同時，再接続，誤申告，早過ぎるバイナリを試験．上記ブラウザ結合でも制御と同時に 640×360 の `bgr8` を受信． |
| V2-5 | 能力に応じた操作，人物世代・映像の照合，対話 ID，手とドラッグ，感情・興味度，発話の経路を実装．追跡 ID 3 の選択，人物入替え，古い枠・回答，余白と画面外の終了を試験．実機ごとの手形・姿勢・発話機器は未検証． |
| V2-6 | この段階ではローカルの模擬受入まで．その後の SkyWay と Unity の確認は[視線操作の検証記録](GAZE.md#plan)を参照する．実機への出力，実機2台の同時操作，長時間負荷と遅延分布，配備先での切り戻しは未実施． |

<a id="individual"></a>

## 1. ROS 2 の設定

ROS 2 の環境を読み込み済みなら，一括起動の設定だけを次のコマンドで確認できる．待受を開始せず，機体 ID，ポート，`dry_run` を表示して終了する．

```bash
ros2 launch teleexistence_bringup receivers.launch.py check_only:=true
```

一括起動の設定方法は TeleExistence_ROS2 の `docs/protocol/v2/RUNBOOK.md` を参照する．以下は個別起動での手動承認試験である．同じポートで一括起動と併用しない．`dry_run:=true` では待受を開始し，機体への指令送信を抑止する．

### 個別起動の準備

Humble で既存の WorldTracker を読み込んだ独立ワークスペースに TeleExistence_ROS2 を置く．TeleExistence_ROS2 の `docs/01_installation.md` に示す依存に `python3-jsonschema` と `libjsoncpp-dev` が含まれる．`teleexistence_interfaces` はリポジトリ直下の `docs/protocol/v2/schema.json` をインストールするため，4パッケージを同じリポジトリからビルドする．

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

試験には未使用のドメインを使う．以下は `teleexistence/config/example.yaml` と `browser_media_bridge/config/cameras.yaml` をコピーして使う例．`TEST_MH`，`demo`，`operator`，`robot`，`front` を両端で合わせる．`origins` には利用するページの正確な Origin を両方に指定する．証明書は接続先のホストに有効で，ブラウザが信頼できるものを使う．`CERT`，`KEY`，`CFG`，`CAMERAS` は各ファイルの絶対パスとする．

- 制御は `v2_room`，`v2_operators`（省略時は `operator_id` のみ），`v2_camera_id` を設定する．`allow_undirected` は v2 では使わない．時計の UTC 差が各端末間で100 ms以内と確認できる場合に限り `v2_clock_verified: true` とする．既定の false では閲覧のみ．ローカル時計の飛びを検出すると再起動・再確認まで許可を停止する．端末間の同期監視は配備側で必要．
- 映像は `camera_id: front`，`name: camera_0`，`track: 0`，`port: 8100`．追加カメラは固定 ID・ポートを分ける．認識・選択連携は制御設定の主カメラ1台．操作者側の映像は `operator_0` 等の別設定とし人物選択に使わない．画面共有の v2 映像転送は対象外．
- v2 の待受はループバックに限定する．ROS グラフには信頼できるローカルプロセスだけを参加させる．明示承認前に許可済みの相手と実際の参加 ID を別途照合する．表示名の許可リストは認証の代わりにならない．共有 DataStream の `to` は論理宛先で，他の購読者から内容を隠す機能はない．

```bash
# 同じ環境の別端末で一つずつ起動
ros2 launch teleexistence_bringup teleoperation.launch.py control_protocol:=v2 \
  config:="$CFG" cert:="$CERT" key:="$KEY" dry_run:=true
ros2 launch browser_media_bridge video.launch.py media_protocol:=v2 \
  cameras:="$CAMERAS" cert:="$CERT" key:="$KEY"
```

人物認識も使う場合は2行目の映像起動を `ros2 launch teleexistence_bringup teleoperation_vision.launch.py media_protocol:=v2 config:="$CFG" cameras:="$CAMERAS" cert:="$CERT" key:="$KEY" recognizer:=external` に置き換える．画像発行元を二重に起動しない．

<a id="manual"></a>

## 2. ブラウザとローカル承認

この例では `v2_access: manual` と `operators=operator` を使う．Room 共有で人物を選ぶ場合は[接続・視線操作の手順](GAZE.md)に進む．

ninjutsu で `npm ci`，`npm run build`．試験用ページの URL 末尾は次のように指定する．API キーを URL に含めない．左側の `robot` は通話相手名，`TEST_MH` は ROS 2 機体 ID．複数の場合は `robots=robot%3DTEST_MH;robot2%3DMH2` とする．

```text
kagebunshin.html?myroomid=demo&myuserid=operator&remoteuserid=robot&controlProtocol=v2&robots=robot%3DTEST_MH&teleopemode=true
kagebunshin.html#robot?myroomid=demo&myuserid=robot&remoteuserid=operator&controlProtocol=v2&robotId=TEST_MH&operators=operator&mediaProtocol=v2&cameraIds=front&streaming2local=true
```

1. ロボット側の制御 WebSocket に接続してから，双方の Call を確立する．制御の既定は `wss://127.0.0.1:8000/v2/control`．操作者のゲームパッドアイコン「操作設定」を開き，対象機体の「接続」→「操作権を申請」．v1 の自由形式の指令は転送しない．
2. 管理者は申請から10秒以内に `v2/pending` の4項目と実際の相手を照合し，次の山括弧を現在の値に置き換えて承認する．承認上限は30秒．許可は最長5秒ごとに区切り，ブラウザが2秒ごとに更新する．1秒ごとの生存通知が3秒途絶えると失効する．

```bash
ros2 topic echo /TEST_MH/teleexistence/v2/pending --once
ros2 service call /TEST_MH/teleexistence/authorize_control teleexistence_interfaces/srv/AuthorizeControl \
  "{session_id: '<session_id>', operator_id: 'operator', member_id: '<member_id>', acquire_id: '<acquire_id>', allow: true, max_duration_ms: 30000}"
```

3. `set_enabled(true)` で v2 の承認を迂回できない．`nod` の結果は既定の模擬設定では `rejected / DRY_RUN`，模擬 TCP に送信できた場合は `sent / OK`．`sent` は TCP 書込み成功まで．`applied` はモード変更や時間指定の感情変化の登録等，ローカルに適用した結果．既に送信した動作の終了・取消や機体の非常停止を保証しない．
4. 「Start Streaming」で選択カメラを送る．映像 WSS は `/v2/media`．`cameraIds=front;left` は公開トラック番号0，1の順で，ポートはローカル開始番号＋トラック番号．映像の表示順とは独立．配信を再開したら診断の `publicationId`，`streamId`，カメラと実際の画像を再照合する．

```bash
ros2 topic echo /TEST_MH/camera_0/status --once
ros2 service call /TEST_MH/teleexistence/confirm_camera_v2 teleexistence_interfaces/srv/ConfirmCamera \
  "{camera_id: 'front', stream_id: '<streamId>', confirmed: true}"
```

選択は公開 ID・配信 ID・有効な枠が一致した映像で行う．現状の座標変換は通常の縦横比維持表示に対応する．別途鏡像・回転・切り抜きを加えた映像での選択は未検証．配信が止まった場合は新しい ID で再開する．

### 手動承認の試験を終える

[追従と動作を止めて配信を終了](../../01_USER_GUIDE.md#stop)し，操作権を返却する．次のコマンドは試験用機体の許可をローカルで解除するために使う．送信済み動作の停止は別に確認する．

```bash
ros2 service call /TEST_MH/teleexistence/set_enabled std_srvs/srv/SetBool "{data: false}"
```

操作接続を切断し，通話を終了して退出する．この試験で起動した ROS 2 の各端末で **Ctrl+C** を押し，プロセスが終了したことを確認する．

## 3. 模擬試験を再現する

実機と分離した空の ROS ドメインで，各試験を順番に実行する．v2 の制御プローブは一時的な機体名・ポート・証明書，ローカルの模擬 TCP 受信器だけを使う．既存の比較試験は[実装計画](IMPLEMENTATION_PLAN.md#tests)を参照．

```bash
colcon test --base-paths "$repo" --packages-select "${packages[@]}" --return-code-on-test-failure
colcon test-result --verbose
python3 "$repo/tools/control_v2_probe.py"
python3 "$repo/tools/video_probe.py" --v2
```

ninjutsu で `npm test` と `npm run test:e2e` を実行．さらに両リポジトリをつなぐ場合は，上の環境で `python3 -u "$repo/tools/control_v2_probe.py" --browser` を起動する．`BROWSER_FIXTURE` に続く4項目を空白区切りで下の環境変数に設定し，100秒以内にテストを開始する．ブラウザ側は Playwright のローカルサーバー `http://127.0.0.1:4193` と専用 WebRTC 接続を使う．SkyWay の Room とシグナリングはローカルの試験用実装に置き換え，WSS は実際の ROS 2 ノードにつなぐ．テスト専用コンテキストで一時証明書を許可する．模擬機体の申請を1件だけ自動承認するのはこの試験プロセス内に限る．

```powershell
npm run build
$env:NINJUTSU_V2_LOOPBACK = '<制御ポート> <映像ポート> <TEST_MH_から始まる機体名> <trial_から始まるRoom>'
npx playwright test -g 'v2 ROS loopback'
Remove-Item Env:NINJUTSU_V2_LOOPBACK
```

ブラウザ側の合格と ROS 2 側の `V2 BROWSER PASS` を両方確認する．運用切替は[段階導入・復旧](IMPLEMENTATION_PLAN.md#rollout)に従う．v1 に戻す場合は権限を解除し，v2 のブラウザ配信と受信ノードを終了してから，両端の版指定を v1 にそろえて再起動する．

<a id="catalog"></a>
## 動作一覧とブラウザの登録

1. `getactions` 対応の MiracleHuman をビルドして起動する．既存の配布用 exe を使う場合は対応を確認する．Unity の制御ポートに `getmotions`，`getactions` を順番に改行付きで送ると，各1行で応答する．旧版の未対応応答ではモーションだけが利用できる．
2. ROS 2 の `teleexistence_interfaces`，`teleexistence`，`teleexistence_bringup` を一緒に再ビルドし，同じ install を使う．制御用 YAML に下記を追加する．ホストは ROS 2 から見た Unity のアドレスに置き換え，WorldTracker の送信先と一致させる．WSL の場合，Windows 上の Unity のアドレスは環境によって異なる．

```yaml
v2_catalog:
  host: 127.0.0.1
  state_port: 9100
  control_port: 21000
  environments:
    N2H.reception:
      motion: [nod, nono, head_roll_left]
      action: [greeting, handsup, bothhand_base, bye_right]
    N2H.teleope:
      motion: [nod]
      action: [bothhand_base]
```

3. 既存の v2 制御 launch で上記の設定ファイルを指定する．初期値は一覧無効．環境名は `Iam=` と完全一致させる．各リストは実行許可で，空配列は閲覧のみ．単独で実行可能と確認した名前だけ許可する．隔離試験では `['*']` で当該種別の全登録名を許可できるが，対象指定や副作用の有無は自動判別しない．
4. 影分身の「操作設定」で対象機体に接続し「動作を管理」を開く．種別を選び名前で検索し，行を選択して「登録」を押す．「登録済み」で保存した動作を選択し「実行」または「登録解除」を押す．映像上部に操作行や登録ボタンは表示さない．保存はブラウザ・オリジン・機体・環境単位．保存した名前は同じブラウザの利用者間で共有される．
5. 閲覧・登録には操作権もカメラも不要．実行には `dry_run:=false` とローカル承認が必要．実機出力を無効化した検証環境で，実行時に1件だけ送信されることを確認する．`sent` は TCP 書込みまでの結果．再取得は現在の確定済み一覧を返し，非同期の再照会で変化があれば自動更新する．

**切り分け**　一覧が出なければ v2 の版，設定の有無，両ポート，環境名，照会先との通信を確認する．アクションだけ取得不可なら Unity の更新状況を確認する．許可対象外・同名・古い登録は実行できない．接続先やポリシー変更後は両 ROS ノードを同じ設定で再起動して操作権を取り直す．復旧は `v2_catalog` を省いて従来の v2 に戻す．

**確認記録**　Unity 2021.3.45f2 の検証用プレイヤー（Mono，実機出力なし）と WSL Humble，ローカルのテスト用 Room・実 WebRTC・制御 WSS で確認．`N2H.reception` では151モーションと53アクションを取得した．2回の通話で各7ページ．初回に3件を登録し，再接続後に `playmotion=nod`，`playaction=handsup`，`playaction=bothhand_base` を各1行送信．頭部の前傾と両手の挙上・復帰を状態配信で確認した．切断時に操作権が失効した．別途，同じ ROS 2 の一覧取得処理を維持して Unity を `N2H.teleope` で再起動した．105モーション・32アクションを取得し，`handsup` の消失，`bothhand_base` の新 ID への切替，旧 ID の拒否を確認した．切替後の機体への動作送信，実 SkyWay と実機は対象外．
