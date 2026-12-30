# Room参加者による視線操作と人物再生

[通信 v2 の目次](00_INDEX.md) ｜ [3DViewer の操作](../../01_USER_GUIDE.md#viewer) ｜ [LAN での視線試験](../../lan/01_RUNBOOK.md#gaze-test)

この手順は `N2H.reception` のローカルデバッグ用．実機出力は使わない．起動した影分身のゲームパッドから「操作設定」を開き，未接続なら「接続」を押す．人物の印や骨格をクリックすると追従し，「選択解除」で止まる．「2D・3DViewer」では視点の切り替えと一覧選択ができる．3Dはドラッグで回転，ホイールで拡大する．動作の保存と実行は既存の「動作を管理」から行う．

## V2-12　Room単位の運用

ロボット側のブラウザに `operators=*`，ROS 2の制御設定に `v2_access: room` を指定する．SkyWayで同じRoomに参加して通話を確立した利用者全員が操作できる．追加の承認，操作者名の事前登録，30秒の操作上限はない．参加用の情報を渡した相手には操作も許す前提で運用する．別の運用先に向けた従来の承認モードは `manual` で，設定省略時も同じ．

1. ロボット側ブラウザは受信元のSkyWayメンバーIDと表示名，宛先とセッションを照合する．表示名は同じRoom内で重複させない．
2. `session.open` に対し `session.ready.payload.roomControlId` を返す．これは接続ごとの識別子で，以降の操作の `controlId` に使う．申請や更新のメッセージは送らない．各接続に返す状態は `authority=mine`．画面の `manual` はロボットの運転モードを指す．
3. 後から別の人が操作すると，直前の継続操作を解除し，保留中の古い指令を世代で区別する．排他的な予約は行わない．1秒ごとのハートビートが3秒途切れるとその接続を終了する．他の参加者は接続を継続できる．再入室時には新しいセッションを作り，以前の操作を再送しない．接続元切替，ローカル停止，時刻異常では操作を止める．

## V2-13　WorldTrackerとカメラモデル

WSL Ubuntu 22.04，ROS 2 Humble，WorldTrackerの `kurima-dev` を使用した．再生用の設定とノードをこのブランチに追加し，既存の `miracle_send_command` とメッセージ型をそのまま使う．

```bash
cd ~/ros2_ws
source /opt/ros/humble/setup.bash
colcon build --symlink-install --packages-select external_connection layer2 teleexistence_interfaces teleexistence
source install/local_setup.bash
export ROS_DOMAIN_ID=187 ROS_LOCALHOST_ONLY=1
ros2 launch layer2 test_human_tracker_layer2_launch.py replay_only:=true
```

専用ランチャーが起動する場合は手動で重ねて起動しない．`replay_only` ではロボット管理，rosbridge，Unity用TCPエンドポイント群，RVizを省き，人物再生とTF，カメラ情報を利用できる．Layer2自身のTCP 7003は稼働し，今回のUnityプレイヤーが接続する．ROSドメインを分けてもTCPポートは共通なので同時に2つ起動しない．既存の引数なしlaunchも利用できる．2台のセンサー設定に同じ `mh_audience_sample.txt` を与えるため，ID数は実人数を示さない．映像や実測したカメラ校正値はこの記録に含まれない．

- `config/env/test/sensors.yaml` が設置位置と回転を与える．視野への写り方には焦点距離と主点も必要．対応する光学フレームをキーに `config/env/test/camera_intrinsics.yaml` で幅，高さと，`horizontal_fov_deg`，`vertical_fov_deg`，`diagonal_fov_deg`，`intrinsics: [fx, fy, cx, cy]` のいずれか一つを指定する．
- 画角からの推定は正方画素，主点中央の仮定で `f = L / (2 tan(θ/2))`．Lには水平幅，垂直高，FPPActionのような対角指定なら対角長を使う．今回の `camera` は1920×1080，**仮の水平62度**．`/replay/camera/camera_info` を2 Hzで配信する．
- 実カメラでは同じ画像の補正済みCameraInfoと時刻付き光学TFを使う．未補正の歪み，主点のずれ，切抜き，反転を放置すると実画像の人物と一致しない．歪みが残るカメラ，別フレーム，期限切れでは2D投影を止める．

既存のv2制御設定に組み込む抜粋を示す．専用ランチャーでは時刻と接続先を検査し，セッションごとに一時設定を作る．実際の配置に合わせて `tracking_to_base` と目の高さの補正を決める．

```yaml
robot_id: N2H
frame_id: center
tracking_to_base: {translation: [0, 0, 0], yaw_deg: 0}
eye_offset: 0.0
v2_access: room
v2_scene:
  optical_frame: camera
  camera_info: /replay/camera/camera_info
  fixed: true
  estimated: true
points:
  - {id: reception_anchor, scene: true, position: [2, -0.5, 1.3], track: 0, center: [-1, -1], diameter: 1}
```

### PTZカメラ

パン・チルトの取付原点はWorldTrackerのセンサー設定に置く．可動部は実測した姿勢で光学TFを更新し，ズームに対応する補正済みCameraInfoを同じ標本時刻で配信する．ドライバーがこの2つを出せる場合はそのフレームとトピックを直接指定する．モーターへの制御指令値は投影に使わない．

WSLのWorldTracker `kurima-dev` にはフィードバックから両方を生成する例もある．固定カメラ用ファイルと切り替えて使う．

```bash
ros2 launch layer2 test_human_tracker_layer2_launch.py replay_only:=true \
  intrinsics_file:="$HOME/ros2_ws/src/WorldTracker/config/env/test/camera_intrinsics_ptz.yaml"
```

この例では `center → camera → camera_ptz_optical` の順に変換する．親の `camera` はパン回転軸上に置き，ゼロ姿勢で右・下・前を正とする光学軸に合わせる．出力の子フレームは別のTF発行元と共有しない．

- `/replay/camera_ptz/joint_states` に `sensor_msgs/JointState` を，静止中も継続して送る．例の関節名は `pan, tilt, zoom`．先頭2つはradで，右パンと上チルトが正．ゼロ点と符号は `zero_rad` と `direction` で調整する．既知の軸間距離や光学中心までの位置を `pan_to_tilt_m` と `tilt_to_optical_m` に指定する．
- zoomはズーム軸の実測位置．単位は `zoom_table.position` と揃える．各位置で画角か補正済み `[fx, fy, cx, cy]` を与え，区間内で4値を線形補間する．範囲外の外挿をしない．例の0〜1と焦点距離は動作試験用で，実機ではレンズごとの測定値が必要．
- TeleExistence_ROS2の制御設定の `v2_scene` を次の内容に置き換える．`fixed: true` と `ptz` の併用は不可．

```yaml
v2_scene:
  camera_info: /replay/camera_ptz_optical/camera_info
  optical_frame: camera_ptz_optical
  estimated: true
  ptz: {max_skew_ms: 50, max_age_ms: 200}
```

人物の標本時刻との差が50 ms以内のCameraInfoのうち，同時刻のTFも引ける最も近いものを使う．200 ms以上古い標本，時刻不明，TF欠落時には2D投影を止める．3D表示とUnity映像の投影は独立して継続できる．既存の `scene.update.camera` のKとTFだけで影分身の2D表示を更新する．実カメラ映像を重ねるときはさらに映像フレームの撮影時刻・配信ID・クロップを合わせる必要がある．PTZ実機の駆動や，実写を3D空間に貼る処理はこの設定の範囲外．

Humble上で仮想JointState，実際のTF・CameraInfo配信，受信側の座標変換を結合試験した．1920×1080，光学座標で初期位置(0.5, 0, 3) mの点が初期(1226, 540)，望遠(1495, 538)，右10度(932, 538)，さらに上5度(932, 818)へ移動した．送信を250 ms止めた後は投影されなかった．

## V2-14　共通シーンと選択

`/integrated_human_data` のHumanListからID，位置，信頼度のある最大32関節を読み，ロボット基準の前・左・上のメートル座標に変換する．ID重複やフレーム不一致は除外する．表示には登録済みの静的な注視点も含められる．人の名前や画像はシーンに含めない．

| v2の型 | 内容 |
| --- | --- |
| `robot.capabilities` | シーン対応時に `scene.subscribe`，優先更新に対応するときは `scene.compact` も広告する |
| `scene.subscribe` | 接続ごとに1回，`controlId` と対応するオプション（`world`，`compact`）を付ける |
| `scene.update` | 全体更新はTTL 550 ms，通常24対象，worldは最大64対象．連番revision，基準機体frame，標本時刻sampledAt，items，camera，viewを送る |
| `gaze.select` | 人物は `kind=human, id, trackEpoch`，物体は `kind=object, id`．再生が途切れた世代はSTALE_TARGETで拒否する |
| `gaze.clear` | 視線追従の選択を解除する |

### 全体更新と優先更新

```mermaid
sequenceDiagram
    participant R as TeleExistence_ROS2
    participant B as 影分身
    R->>B: robot.capabilities（scene.compact）
    B->>R: scene.subscribe（world, compact）
    R->>B: 全体 revision 1（物体を含む）
    R->>B: 優先 revision 2（baseRevision 1）
    R->>B: 全体 revision 3（objectRevision 1）
    R->>B: 優先 revision 4（baseRevision 3）
```

全体は約10 Hz，選択人物とロボットはその間にも送信し，合計約20 Hzを目標にする．接続ごとに `compact: true` を明示した場合のみ有効．ロボット側のブラウザも共通スキーマに対応する版を使う．旧購読は独立した全体データのみを受け取る．

- **人物**　`packedBones` があるとき `bones` は空配列．1関節7バイトを連結してBase64化する．先頭は関節番号（0～31），続く3値は同じ人物の `point` からの差（mm，符号付き16ビット，リトルエンディアン）．範囲外なら数値配列に戻す．過去の骨格には依存しない．
- **優先更新**　`baseRevision` が直前の全体更新と一致するときだけ適用する．TTLは250 ms．選択人物のIDと世代が一致しない場合は差し替えない．他の人物，カメラ，投影行列，全体の期限を保持する．全体を逃した場合は次の全体まで古い基準の差分を破棄する．
- **仮想物体**　`objectRevision` が現在の全体の連番なら表示形状を含む物体一覧を置き換える．同じ物体一覧の再送は通常省略し，変更・消滅時および約800 msごとに再送する．一致する一覧を保持していないときは復旧まで表示しない．
- **上限**　外側のヘッダー用領域を残し，本文の目安を30,500バイトとする．混雑時は追加ロボットや非選択人物の骨格から削減する．

2Dは `camera.tf` で右・下・前の光学座標へ移し，正の奥行きZに対して `u=fx X/Z+cx`，`v=fy Y/Z+cy` とする．3Dは同じ対象の座標から描画し，2Dの画角外も選べる．重なりはクリック範囲内で手前を優先する．描画した印から対象IDを取り，ROS 2が最新の位置を解決する．深度の分からない空白から任意の3D点は生成しない．従来のカメラ画像に対する `kind=image` と領域指定は独立している．

## V2-15　人物の追従と座標指定による視線制御

**Unity での人物追従**　`v2_scene.world` と `v2_human_tracking` を有効にし，MiracleHuman が ROS-TCP-Endpoint 経由で `/integrated_human_data` を購読する．Controller 方式で目・頭または目・頭・体を動かす場合，有効な顔（頭の中心）・左手・右手について，選択時に `maintargetname` と `playthismotion` を送る．その後の追従は Unity が行う．[TeleExistence_ROS2 の設定と対象の条件](https://github.com/hil-erica/TeleExistence_ROS2/blob/main/docs/protocol/v2/GAZE.md)を参照する．

### 左手を選んだときの通信

```mermaid
sequenceDiagram
    participant B as 影分身
    participant T as TeleExistence_ROS2
    participant W as WorldTracker
    participant U as MiracleHuman
    W-->>T: /integrated_human_data
    T-->>B: scene.update（人物 ID・世代・関節）
    B->>T: gaze.select（人物 ID・世代・左手）
    T->>W: /N2H/miracle_send_command
    W->>U: maintargetname と playthismotion
    loop 追従中の人物更新
        W-->>U: 人物データ（ROS-TCP-Endpoint 経由）
        U->>U: 選択した人の左手の位置を更新
    end
    B->>T: 選択解除で gaze.clear
    T->>W: 追従解除の指令
    W->>U: 追従を解除
```

*図1　[左手を指定して人物を選ぶ](../../01_USER_GUIDE.md#viewer)例．影分身と ROS 2 の間はロボット側ブラウザが中継する．人物データの配信は選択前から続いており，Unity は更新のたびに対象の位置を求める．*

3DViewer に人物が出れば，図の `scene.update` までを確認できる．それでも視線が動かないときは，選択した人物の ID と部位，指令の送信結果，Unity の `/integrated_human_data` 購読を順に確認する．`sent / OK` だけでは指令後の追従を確認できない．

### 座標を送る場合

`v2_actions.py` → `Controller.activate` → MotionIntent → `commands.gaze` → `/N2H/miracle_send_command` を通る．ROS 2の前・左・上をUnityの `(-y, z, x)` に変換し，目・頭・体に送る．追跡消失時は選択を解除する．今回のN2H.receptionの `Objects=` は空だったため，物体試験は上記の固定点 `reception_anchor` を使用した．Unity内の任意の動く物体を自動登録する機能は含まない．

## V2-16　実SkyWayのUnity映像

WorldTrackerの仮想カメラとUnityの描画カメラは視点が異なる．映像はウィンドウキャプチャからSkyWayへ直接流す．ROS 2には描画時刻・プレイヤーPID・矩形サイズ・投影行列を送る．映像をROS 2で復号して重ね直す必要はない．

- MiracleHuman `phoneme_viseme` の作業コピーで `TeleExistence_ROS2/tools/unity/TelepresenceView.cs` をAssets直下，`BuildReplay.cs` をAssets/Editorに置く．Unity 2021.3.45f2 のバッチモードで `-executeMethod BuildReplay.Build` を指定すると，StartMenu2とN2Hを含むWindowsプレイヤーをReleaseに作る．既存配布物と分離し，必要なrobot_settingsとリソースを対応させる．
- `MiracleHuman.exe -localdebug -selectrobot N2H -env reception -tele-view 19427` で，アバターと観客を横から見渡す視点を設定する．UnityのMain Cameraから，ビュー行列，投影行列，pixelRectとWindowsのウィンドウ描画領域を使い，ロボット基準の各点を映像左上原点の正規化座標に変換する4×4行列を送る．検証用の3点を表示する場合だけ `-tele-reference` を追加する．
- 専用ランチャーがWindowsのループバックUDPで起動したPIDのデータだけを受け，標準入力経由でWSLの `/N2H/teleexistence/v2/unity_view`（std_msgs/String）へ渡す．独自起動で同じ処理を行う場合は `forward_view.py --pid <WindowsのPID>` の標準出力を，同じROSドメインで動く `forward_view.py --topic /N2H/teleexistence/v2/unity_view` の標準入力へつなぐ．専用ランチャーとは併用しない．
- 影分身のロボット側がUnityウィンドウに対応するpublicationを付ける．受信側は一致する映像にだけ重ねる．位置がカメラの背後・クリップ範囲外，縦横比の差が0.006以上，映像と投影の時刻差が250 ms以上，映像更新が400 ms以上途絶した場合は対象を選べない．動画の一時停止，切断，シーン失効時にも重畳を解除する．ブラウザがcaptureTimeを提供しない場合は受信時刻で近似する．

<a id="plan"></a>
## 実装順と検証結果

| 工程 | 確認した内容 |
| --- | --- |
| V2-12 | 通常の名前と別の未登録ユーザー名で実SkyWayに接続し，操作申請なしで30秒を超えて操作した．参加者間の交代とタイムアウトは単体試験で確認 |
| V2-13 | WSLの人物再生，カメラモデル4通り，誤ったフレームと失効の除外を確認 |
| V2-14 | 2D，3DViewer，映像上のクリックで同じ人物ID 4を選択．各経路で `sent / OK` を受信 |
| V2-15 | 人物と固定点を切り替え，Unity側で関節角の変化を観測．試験中の変動幅は右目Y 38.4度，首Y 16.3度，体幹Y 1.6度．自律的な動きも含み，目標への追従誤差を示す値ではない |
| V2-16 | 同一PCのChrome間で実SkyWay P2Pを使用．964×646の復号映像で3点の位置誤差は0.45，1.07，0.25 px．15フレームのcaptureTimeからexpectedDisplayTimeまでの中央値は38 ms．映像停止時の重畳解除と復帰も別の接続で確認 |

再生を継続した際に人物が一時的に消える現象に対し，シーン用HumanListの受信を深さ1・BEST_EFFORTにした．変更後の通常起動で92秒間に受信した908件のシーンはすべて人物，camera，viewを含み，HumanListの時刻とscene.update送信時刻の差は42〜44 msだった．500 ms以上古い人物データは引き続き除外する．

この計測はUnityの既知点を基準にした画面投影の検証．人物検出の空間精度やロボットの応答時間は測っていない．別PC・別回線，実カメラ画像の校正，実機，連続的なウィンドウサイズ変更や配信中のカメラ交換は別途検証する．

### カプセル選択と映像投影の負荷見積もり

FPPActionの `CameraController` は画角と距離からカメラ画像の平面を作る．`LookObjectSelector` は部位の外接ボックスと選択レイの交差を比較する．ブラウザでも既存の関節列をつなぎ，部位別の太さを持つ線分で選択範囲を広げられる．形状は影分身で計算し，DataChannelに追加で送らない．映像も既存のSkyWay受信トラックをWebGLテクスチャに再利用できる．

| 確認項目 | 測定結果 |
| --- | --- |
| 人物再生時のROS 2出力 | 180件，約10 Hz．人物6〜9人，中央値7人．1シーンのJSON中央値5,958バイト．シーンのみ約483 kbit/s．SkyWayによる転送処理と映像・通信ヘッダーは含まない |
| 画面上の点とカプセルの距離判定 | 7人154区間で中央値0.0015 ms，24人528区間で0.0045 ms．各条件で200回ごとの平均を100組計測 |
| 合成720p映像を平面1枚へ投影 | Chrome，Intel内蔵GPU，WebGL2，約30 fps，100フレーム．テクスチャ更新，描画と同期の中央値0.7 ms，95パーセンタイル1.7 ms |

後の2項目は実装前の単体計測．実写の受信・復号，複数映像，関節描画，ほかのUIを合わせた負荷は含まない．視聴者が増えると現在の接続別のシーン生成とRoom全体への配信が重なる．多人数時は同一シーンの重複送信，送信待ち時間，操作遅延を優先して測る．

## WorldTrackerの空間表示とFPPActionの手動操作

対象は3DViewer，2D投影，視線，表情・感情，手動モーション・アクション．独立した自動撮影や行動制御は含まない．設定例はローカルデバッグの N2H.reception 向け．

```yaml
v2_scene:
  optical_frame: camera
  camera_info: /replay/camera/camera_info
  estimated: true
  fixed: true
  world: true
  manual_controls: true
```

- v2 の robot.capabilities に scene.world を出す場合，影分身は scene.subscribe の world を true にする．従来の購読には拡張データを含めない．schema.json と MotionIntent.msg を更新したので，両ブラウザとROS 2側は同じ版で運用する．WSLで `colcon build --symlink-install --packages-select teleexistence_interfaces teleexistence` を実行し，環境を読み直した新しいプロセスで起動する．
- 人物は /integrated_human_data，物体は /env_objects の DynamicObjectList，姿勢は /N2H/miracle_out の Robot および /robot_list_miracle_out の RobotList から取得．frame_id と TF，tracking_to_base で同じロボット基準へ変換する．未解決のフレームを原点に置かない．重複するロボットIDは統合する．500 ms更新されない姿勢は非表示．ロボットの形状はWorldTrackerの可視化と同じ円柱近似で，body_position・body_rotation・body_scale を用い，Z長は2倍にする．青い線は頭部の向きの目安．
- 物体は変更時のみ配信するため，RELIABLE・TRANSIENT_LOCAL で最後の配置を受信し，更新・削除・配信元の消失を反映する．形状はCUBE・SPHERE・CYLINDER．表示名と操作用IDを分離し，ROS 2側で現在の位置と is_look_target・is_pointing_target を照合する．FPPActionの動作対象には action_object を使う．
- 1台あたり最大96部位，1画面で最大8台・64項目．32 KiBのv2上限に余裕を持たせ，過大な場合は骨格の詳細，追加のロボット，末尾の項目の順に省略する．映像トラックの追加はない．旧版の通信量にロボット姿勢と物体のデータが加わる．
- gaze.select の mode は head・body・action，method は controller・action，speed は0.1～4倍．joint を指定した場合は当該の関節を追従する．欠測または人物の世代変更で解除する．空き位置は scene_cursor だけが座標を指定でき，距離はロボット原点から0.15～30 mに制限する．これは空間上の入力範囲で，実機の安全可動域を保証する仕組みではない．
- manual_controls を有効にした環境では face.play で MoodBasedFACS・fullsmile・eye-open・eye-halfclose・eye-close を指定できる．emotion.set と interest.set は遷移時間を指定できる．catalog.play では再生速度0.1～3倍・強度0～1を指定できる．名前はROS 2側が最新のカタログIDと項目IDから解決する．motion.stop は reset=all_playing_motions を送る．同一ロボットで動作中のほかのモーションにも影響する．sent はUnityへのTCP書き込み，applied はROS 2側での適用を示す．表情の変化量や動作完了を示す応答は含まない．

### 組み合わせ動作

catalog.combine を提示した場合，catalog.play に先頭の delayMs と追加の additional を指定できる．各要素は entryId・kind・delayMs・speed・intensity で，先頭を含めて最大8件．開始遅延は0～10000 ms．画面では保存した名前と種類を現在の一覧から引き直し，ROS 2の受け付け時とUnity送信直前にも全項目のID，種類，実行可否を検査する．1つでも不一致ならセット全体を拒否する．1つの playthisaction でまとめて送るため，ブラウザから遅延タイマーで複数の指令を連投しない．

手動プリセットは FPPAction.AndroidEye_TeleOpe の18種類．保存したセットとプリセットは実行可能なカタログから再解決する．専用のローカルデバッグ起動では，既存の実行可能な動作に以下を加える．実機の運用設定は変更しない．

```yaml
motion: ["lefthandbaseposition","stomach-handgather-lefthand","byeup_left_hand_action_object","left_hand_palmup2action_object","left_hand_palmside2action_object","left_hand_pointing2action_object","this_leftside","righthandbaseposition","stomach-handgather-righthand","byeup_right_hand_action_object","right_hand_palmup2action_object","right_hand_palmside2action_object","right_hand_pointing2action_object","this_rightside"]
action: [face_fullsmile, face_MoodBasedFACS, face_eye-halfclose]
```

### 専用の再生環境

元の replay_only ではロボットと物体のノードが動かないため，N2H用の起動スクリプトが別途2ノードを起動する．物体配置の記録がないため，TeleExistence_ROS2 の teleexistence/config/reception_objects.yaml を検証用に使用する．受付台・案内灯は視線・動作対象，支柱は表示専用．reception_anchor は従来の固定点．実際の環境で既に /env_objects を配信している場合は検証用の配信を併用しない．

```bash
ros2 run external_connection miraclehumanstreamer_client --ros-args \
  -p "hostname:=$UNITY_IP" -p port:=9100 -p robot_id:=N2H -p frame_id:=center \
  -r /robot_out:=/N2H/miracle_out -r /human_list_out:=/N2H/stream_human_list \
  -r /miracle_error_out:=/N2H/miracle_error_out -r /miracle_warning_out:=/N2H/miracle_warning_out
ros2 run tools dynamic_object_broadcaster --ros-args \
  -p "config_file:=$HOME/ros2_ws/src/TeleExistence_ROS2/teleexistence/config/reception_objects.yaml"
```
