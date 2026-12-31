# 通信プロトコル v2 実装計画

**2.1-draft.1　環境別の動作一覧と登録**　[共通仕様](SPEC.md) ・ [JSON Schema](schema.json) ・ [通信例](examples.json)

**V2-12〜16　Room共有・人物再生・視線操作**　[設定・通信・検証結果](GAZE.md#plan)．`v2_access: room` と `operators=*` の組み合わせでは，同じ Room で通話した参加者全員が申請なしで操作できる．以降の承認・更新・返却の手順は従来の `v2_access: manual` 用．

**今回の追加分**　[仕様 §5.2](SPEC.md#catalog) ・ [実装手順 V2-7〜11](#catalog-plan) ・ [受入試験 A15〜A25](#catalog-tests)．現行の Schema・通信例は `2.1-draft.1`．V2-0〜6 は既存の移行工程として残す．

**最初の結合目標**　操作者 A が MH1 の操作許可を得て `gesture.play(nod)` を1回送る．模擬 Unity の MH1 に1行，MH2 に0行．A には元の ID に対応した `accepted → sent` を返す．通話だけを Close した後，ロボット側ブラウザの WSS が残っても新しい要求は0件．この試験は映像，人物センサー，ISHIKI を起動せずに行う．

## 1. 範囲と前提

次の表は V2-0 開始前の基準．今回の追加開発の基準コミットは [V2-7〜11](#catalog-plan) に記す．

| 対象 | 移行開始時点 | v2 の責務 |
| --- | --- | --- |
| `ninjutsu` | 基準コミット `2a0554d` と開発中のローカル版．`src/control/channel.ts` が受信本文を抽出し，`src/app/workspace.ts` が `socket.send(body)` を呼ぶ．逆方向は `fromBridge` で全員宛てになる． | 操作生成，通話相手・世代の照合，JSON 全体の配送，状態と結果の UI，カメラ識別． |
| `TeleExistence_ROS2` | 基準 `de5e608`．`websocket_gateway.py` は WSS 接続ごとに ID を作成し，受信後に採番．`teleoperation_controller.py` がローカル許可を管理し，`miraclehuman_adapter.py` が結果を返す． | 通話ごとの権限，コマンドの検証と変換，複数行の結果集約，既存サービスへの送信，映像との照合． |
| WorldTracker | 既存の機体制御，人物・機体状態，投影・統合を利用． | **変更なし．** 既存の `install` を利用する．ソース，YAML，起動構成，インターフェース，リポジトリの依存定義を編集しない． |

`ninjutsu` の既存設計で保留となっていた通信 v2 をこの別工程で扱う．開発中の `src/session/transport.ts`，`src/adapters/local/pair.ts` 等は作業ツリーの状態も確認してから着手する．v1 の P0〜P8 と ROS 2 の移植工程 P0〜P5 は継続する．以下の `V2-0〜6` は通信規約の移行工程で，移植計画の映像認識工程「V2」と区別する．

**実装状況**　V2-0〜5 の実装と V2-6 のローカル結合試験を進めた．[起動手順・確認済みの範囲と残課題](RUNBOOK.md)を参照．以下の受入条件には実環境での未確認項目も含む．

## 2. 実装順と成果物

| 工程 | ninjutsu | TeleExistence_ROS2 | 次に進む条件 |
| --- | --- | --- | --- |
| V2-0　v1 固定 | 49例と現行の Close 試験を保存 | 既存の制御・映像試験を再現 | 旧動作と既知の制約，変更前の配備値を記録 |
| V2-1　共通形式 | 型，検証，v2 専用経路 | Python 検証と制御 WSS の版選択 | 両端で共通例が一致．誤版・誤宛先で指令0件 |
| V2-2　操作権 | 通話世代，失効通知，申請と状態表示 | 機体単位の排他，ローカル承認，期限と重複排除 | 競合・再接続・期限超過時の不正な許可0件 |
| V2-3　動作と結果 | うなずき，モード変更，相関表示 | 受理・結果・状態同期，順次送信 | 冒頭の結合目標と障害試験を通過 |
| V2-4　映像 | 開始交渉，公開 ID とカメラ対応 | C++ の開始交渉，復号，診断 | 4形式・2カメラ・再接続で誤った対応0件 |
| V2-5　操作拡張 | 動的パネル，対象選択，手，対話 | ID と鮮度の照合，能力，周辺機能 | 未対応操作を抑止．古い人物・枠・回答の誤適用0件 |
| V2-6　段階導入 | 新旧の選択，実通話，切り戻し | 模擬・Unity・実機の順で受入 | 比較値，停止，復旧を配備先ごとに確認 |
| V2-7　一覧の契約 | 新型・共通例・検証 | 同じ契約で検証 | 旧40型と追加4型を両端で照合 |
| V2-8　取得元 | 受入用の模擬データ | 環境同定・モーションとアクションの登録名照会 | 2環境の候補と無効理由を再現 |
| V2-9　配信と実行 | 送受信試験 | ページ取得，世代管理，送信時の再照合 | 許可した1件だけを既存サービスへ送信 |
| V2-10　選択画面 | 中継・取得・検索・単発実行 | 模擬ノードで結合 | 通話・機体・環境をまたぐ誤操作0件 |
| V2-11　環境切替 | ブラウザ結合・互換性 | Unity 結合・切り戻し | A15〜A25 と未実施条件を記録 |

V2-1 の後は V2-4 の映像単体を並行して進められる．V2-5 で制御と映像を結合する．各工程では先に試験入力と期待出力を確定し，両リポジトリの変更を対応する組としてレビューする．

### V2-0　契約と既存挙動の固定

- 正本は `ninjutsu/docs/protocol/v2/`．`SPEC.md`，`IMPLEMENTATION_PLAN.md`，`schema.json`，`examples.json` の4ファイルを `TeleExistence_ROS2` の同じ相対パスに同期する．CI では同じ版の4ファイルを LF に正規化して照合する．参照先を暗黙の最新ブランチにしない．
- 既存の `ninjutsu/docs/compatibility/v1-samples.json` は書き換えない．v1 の本文，回答の複写，ルーム配信，旧版固有の挙動と新版で修正済みの挙動を分ける．現行の送信経路で Call 中・Close 後・再 Call 後が新版で 1→0→1 になることを再確認する．
- 配備時の機体，実効ポート，参加者，校正，カメラと ROS トピック対応，停止手段を記録．ローカル版の通信経路と実通話の認証・購読元が等価かを個別に扱う．

### V2-1　バージョンと検証

- **ブラウザ**　`src/protocol/v1/` は維持し，`src/protocol/v2/` に型，受信検証，送信生成，失敗理由を追加．`src/config/launch.ts`，`src/app/endpoint.ts`，`src/control/channel.ts`，`src/adapters/bridge/control-socket.ts` に明示的な版選択を通す．通常の SkyWay 起動で `controlProtocol` と `mediaProtocol` の既定は v1．LAN 直接接続は両方とも v2 を使う．テキストからの版の推測や自動降格は行わない．
- **ROS 2**　`teleexistence/teleexistence/` の既存 `protocol.py` を v1 として維持し，`protocol_v2.py` を追加．`websocket_gateway.py`，`settings.py`，制御 launch と bringup で明示設定・Origin・WSS パス・サブプロトコルを照合する．`dry_run:=true` と初期無許可を維持する．v2 リスナーでは `allow_undirected` を無効にする．
- **共通**　Draft 7 検証器を開発依存として明示し，TypeScript と Python の契約試験で同じファイルを読む．C++ は映像3型について同じ制約と通信例を試験する．重複キー，バイト上限，値域，未知キーを追加確認．生の資格情報や本文はログに残さない．

### V2-2　操作権と切断

- **ブラウザ**　`src/session/session.ts` と `subscriptions.ts` の `memberId` と購読世代を利用する．`src/control/route.ts` と `src/app/workspace.ts` で機体 ID，通話，送信方向を照合する．v2 では `relay: 'connected'` だけで動作許可しない．切断時は先に送信を止め，`bridge.detached` を発行．再 Call，Room 復旧，WSS 差替えは新しい通話で開始する．
- **Gateway**　1本の WSS に結び付いた通話表を保持．接続世代と `sessionId` を分け，申請・入力へ送信元，要求 ID，期限を渡す．`ConnectionState` の WSS 生存とは別に，通話の生存通知を Controller で監視する．未確定の結果は相関表へ保存する．
- **Controller**　`teleexistence_interfaces` 内に例として `AuthorizeControl.srv` を追加．要求は `session_id, operator_id, member_id, acquire_id, allow, max_duration_ms`，応答は `success, reason`．機体別のローカルサービスで未決申請と完全照合する．申請一覧はローカルの管理者用に限定する．権限移譲は旧権限の解除確認後に行う．`set_enabled(false)` は維持する．
- **Adapter**　失効世代・セッション・単調時計の期限を各行の送信直前に照合する．期限を超えた応答，エラー，失効時は残りを捨てる．開始・終了指令を遅延した更新で上書きしない．ローカルタイマーで異常を処理し，ブラウザの終了処理だけに依存しない．

### V2-3　最小操作と結果

1. 最初の許可対象を `gesture.play(nod)` と `operation.mode.set(manual)` に限定．その他の動作は能力から外す．`commands.py` に公開名と登録動作の対応を置き，任意文字列を実行しない．
2. `OperationEvent` に送信元の `id`，`sessionId`，`controlId`，`seq`，期限を渡す．1操作から複数の `MotionIntent.request_id` が生じる場合の対応表と行番号を Controller で管理する．`DispatchResult` の集約から `command.result` を生成し，Gateway から元の操作者だけに返す．購読者の増加で実行回数を増やさない．
3. O は要求と最終結果を表示．`accepted` で動作成功にしない．上書き，部分失敗，結果不明を区別し，再接続後に最後の操作を再送しない．`state.get`，`state.snapshot`，`robot.capabilities` の最小構成を提供する．
4. `tools/control_probe.py` 相当の v2 版を追加し，テスト用の WSS と `teleoperation.launch.py` を通る通常経路で結果を確認する．機体を動かせる設定は模擬サーバーだけに向ける．

### V2-4　映像の直接受信

- `ninjutsu/src/adapters/bridge/media-socket.ts` は現在，WSS 接続後に新規フレームを最大12秒待つ．ROS 2 の無画像タイムアウト初期値は3秒．準備を接続前に移し，`media.ready` を受けるまで録画データを送らない．待機中のカメラ変更・停止で古いコールバックを破棄する．
- `src/media/sources.ts`，公開処理，`src/ui/video-layout.ts` で，設定上の固定名・SDK の公開 ID・配信世代・表示順を分ける．ローカル試験では公開 ID に相当する一意な ID を生成する．接続先とカメラの対応が判明しない場合は自動枠を操作不可とする．
- `browser_media_bridge/src/websocket_server.cpp` で `接続 → open待ち → ready → バイナリ配信 → 切断` の遷移を実装．`browser_video_receiver.cpp` と `gstreamer_decoder.cpp` は初期化時刻，実際のストリーム情報と制限値を照合し，診断に識別情報を追加する．
- `browser_media_bridge/config/cameras.yaml` と `teleoperation_vision.launch.py` で設定の重複を検出する．v1 の `confirm_camera` は維持し，v2 は `camera_id, stream_id, confirmed` を指定する別サービスを本システム内に設ける．V2-4 では複数カメラの受信と1台の認識連携を分けて試験する．既存の `vision` をカメラごとに追加起動する場合は別名前空間と適切な TF を使う．

### V2-5　機体能力，対象，手，対話

- `ninjutsu/src/ui/operation.ts`，`drawings.ts`，`requests.ts` と `src/control/requests.ts` に，能力ごとの有効化，画像座標の逆変換，人物世代，描画の失効，質問 ID の照合を追加．v1 の任意ボタンは v2 で許可した操作に対応するものだけ表示する．
- ROS 2 の `targeting.py` と `vision.py` は `unique_id` と追跡元，世代，確認中のカメラ，時刻を照合する．`attention.py`，`auxiliary.py` で手動優先，ドラッグ継続，質問終了，発話と感情の有効条件を適用する．校正と出力先がない機能は既定で無効．
- アナログ手操作，対象ごとの動作，発話装置は配備先の能力に合わせて個別に試験する．自由形式の IC 指令，任意の WM 書込み，機体側完了の推測は対象外．

<a id="catalog-plan"></a>
### V2-7〜11　環境別の動作一覧（2.1）

**進捗**　V2-7〜10 を実装．V2-11 は検証用 Unity の `N2H.reception` で，一覧取得，登録，通話切断・再接続，3動作の送信と関節変化を確認．さらに `N2H.teleope` に切り替えて ROS 2 の取得結果と旧 ID の失効を確認した．実 SkyWay・実機への導入は未実施．[手順と制約](RUNBOOK.md#catalog)．

**結合目標**　同一の v2 通話で，操作者が `N2H.reception` のモーション `nod` とアクション `handsup`，`bothhand_base` を検索・選択し，それぞれ1回だけ実行できる．テスト用 YAML のジェスチャー差替えは不要とする．次に Unity を別環境で起動し直し，以前の選択が一度も送信されないことを確認する．

#### 着手時点の根拠

- 基準は `ninjutsu 8bff36b` と `TeleExistence_ROS2 c8d93d4`．前回の N2H.reception 試験は一時設定で `nodding` と `greeting` を差し替え，`gesture.play` から `playthisaction` を送ったもの．13種類の動作を確認済みだが，新しい一覧取得・`playaction` の受入実績には含めない．
- 検証用 Unity の `Iam=N2H.reception` と `getmotions` 応答を確認．151件，重複なし，`nod` を含み `greeting` と `handsup` は含まなかった．確認した配備の JSON 数は `N2H` がモーション10・アクション1，`N2H.reception` が119・52．`N2H.teleope/actions` の定義は31件．`handsup` は `N2H.reception` にだけあり，`bothhand_base` は両環境にあった．これらは検証時の観測値で，公開件数や他環境の合格条件にはしない．
- 実装根拠は MiracleHuman の `Assets/SpringMan/scripts/` 配下の `Network/StateStreamer.cs`，`Tools/LocalDataManager.cs`，`Network/RemoteController.cs`，`Motion/MotionManager.cs`，`Action/ActionManager.cs`．モーションの一覧は起動時のキャッシュで，アクションはシーン内登録と複数の設定層を含む．ファイル列挙だけでは Unity の全登録を再現できない．
- 現行の `settings.py` の2キー制約，`v2_actions.py` の公開名対応，Option のうなずき・挨拶を維持する．既存 `behavior.execute` の対象別アクション，`examples.json` の `catalog` 配列も別用途のため流用しない．

#### V2-7　契約と共通試験データ

1. [§5.2](SPEC.md#catalog) を基に正本の `schema.json` に `catalog.get`，`catalog.page`，`catalog.changed`，`catalog.play` の4型と `STALE_CATALOG` を追加する．型ごとにトップレベルの `oneOf` は1分岐とし，先頭・続きの判定は `catalog.get.payload` 内に置く．Python の型別検証器と TypeScript の Ajv で同じ制約を使用する．
2. `examples.json` に新しい `catalogTrace` を用意し，能力通知，閲覧，2ページ取得，権限取得，両種別の実行，結果，更新，古い ID の拒否を収録する．正常系と形式異常，形式は正しい状態異常を分ける．版番号を揃え，両リポジトリの4ファイルを照合する．
3. `tests/v2-wire.test.ts` と `teleexistence/test/test_v2.py` に新しい配列を読ませる．従来の40型の回帰と追加後の44型を区別し，型の集合・参照先・件数を検査する．旧パケットをそのまま受け付けることを確認する．実行側が揃うまでは能力通知に追加しない．

#### V2-8　TeleExistence_ROS2 での一覧取得

- `settings.py` と `config/example.yaml` に，既定無効の `v2_catalog` を追加する．既存の制御 launch の `config` 引数で接続先・環境ごとの実行許可リストを渡す．照会先とサービス送信先が同じプレイヤーであることを配備時に確認する．
- Adapter 内に一覧管理モジュールを追加する．環境識別とモーション照会には専用の接続を使い，タイムアウト，改行までの分割受信，無関係な通知，応答長上限を扱う．`StateStreamer` の接続維持時は不要な状態データを読み捨てる．起動・再接続・手動再取得で再照会し，環境同定前や古い接続からの応答を採用しない．
- MiracleHuman の `phoneme_viseme` で `RemoteController` に `getactions` を追加し，`ActionManager.GetActions()` の有効な登録名を要求元へ返す．TeleExistence_ROS2 は `getmotions` と `getactions` の応答だけから一覧を作成．ファイルの共有・解析は行わない．旧 Unity の未対応応答と空一覧を区別する．
- `catalog.py` のワーカーで2秒ごとに登録を照会し，閉じた接続は再確立する．Adapter は `v2/catalog` に世代付きの一覧を発行し，Controller は `v2/catalog_refresh` で再照会を促す．`MotionIntent` の `catalog_id, entry_id, entry_kind` を Adapter が現在の登録と照合する．

#### V2-9　TeleExistence_ROS2 での配信・送信

- `teleexistence_interfaces` に一覧の世代，状態，環境，公開項目を渡す機体別の内部インターフェースを用意する．Adapter 再起動・通知途絶を識別し，古い状態を有効扱いしない．`MotionIntent` に一覧世代・項目 ID・種別を明示して渡す．既存の `generation` は操作権専用とし，`session_id`，`request_id`，`valid_until_ns` も維持する．
- `v2_sessions.py` の閲覧処理に `catalog.get` を追加する．通話確定，宛先，期限，重複の検証後，操作権の所有者判定前に分岐する．ページ作成・送信量を制限し，切断・権限失効・生存通知を優先する．取得要求は動作回数にも権限更新にも含めない．
- `v2_actions.py` で能力通知と `catalog.play` の検証を追加し，一覧変更時は表示と未送信要求を失効させる．`miraclehuman_adapter.py` と `commands.py` で送信直前に同世代の項目を再解決する．標準の `DispatchResult` と元要求を対応付け，拒否・部分失敗・結果不明を区別する．
- 実行は既存 `/<robot_id>/miracle_send_command` に1行だけ渡す．`tools/control_v2_probe.py` と模擬 TCP 受信器に，照会と実行の接続を分けた検証を追加．この工程ではWorldTrackerの既存の経路を使う．MiracleHuman 側は照会コマンドの追加に限定する．

#### V2-10　ninjutsu の選択画面と中継

- `src/protocol/v2/wire.ts`，`client.ts`，`intent.ts` で4型の送受信方向を制限し，R の中継と O の取得を追加．機体・通話・購読世代ごとに取得中の要求 ID，ページ，確定一覧，選択を分ける．旧応答の破棄，取得失敗からの再取得，能力撤回，選択の無効化を試験する．
- `src/ui/v2.ts` から動作一覧の表示を分離する．ショートカットとは別に環境名，種別と件数，名前検索，選択，実行，再取得，実行不可の理由と結果を表示する．検索中に状態通知でフォーカスや入力を失わない．実行結果を別機体や別の選択に付け替えない．
- `src/protocol/v2/catalog.ts` でページ結合と登録名のブラウザ保存，`src/ui/catalog.ts` で検索・登録・登録解除と実行を担当する．映像領域の上に行を増やさず，既存の「操作設定」から利用する．登録済み動作は管理画面内に限定する．開閉後も映像領域の寸法が変わらないことを検証する．消失・同名・許可外項目の禁止，環境別の保存，保存失敗，セッションをまたぐ ID の再解決を検証する．
- Playwright で両ブラウザを通し，映像なしの閲覧，操作権の取得・返却，2台同時接続，狭い画面，再接続，操作中の更新，旧 R を含む組合せを確認する．v1 と従来ショートカットの回帰試験も行う．

#### V2-11　結合確認と段階導入

1. 模擬環境で [A15〜A25](#catalog-tests) を先に通す．両アプリのビルドと試験，WSL の正式な launch，`dry_run` での送信0件を確認する．
2. 実機出力を無効にした Unity で `N2H.reception` と別環境（例 `N2H.teleope`）を使う．各環境で取得元と一覧を突合し，同じブラウザから代表例を1件ずつ実行する．切替前に共通の項目 ID と環境固有の項目 ID を記録する．切替後は同名でも新しい ID に変わり，前の ID では実行できないことを確かめる．Unity ログと `StateStreamer` の関節変化を記録する．次に実 SkyWay の専用 Room で同じ試験を繰り返す．未実施の条件は区別する．
3. `RUNBOOK.md` に配備表，照会ポートの確認，再読込み，部分取得時の診断，受入記録を追記する．復旧時は操作権を解除し，一覧機能を無効化して能力から外す．通話を張り直し，従来の v2 操作を再確認する．動作要求の自動再送・旧形式への変換は禁止．

<a id="tests"></a>
## 3. 受入試験と記録

試験は専用の ROS ドメインで行う．同じ入力を通常業務の機体へ同時送信しない．単なる Schema 検証と，経路・状態を含めた実行試験を分ける．

| ID | 入力・障害 | 合格条件 |
| --- | --- | --- |
| A01 | `examples.json` の `trace` 16件，`mediaTrace` 2件，`catalog` 29件，`catalogTrace` 19件，`invalid` 17件 | 全44型の形式正常66件を受理，構造異常17件を拒否．世代違いの実行可否は別に検証． |
| A02 | 重複キー，32,769バイト，未知型，版・WSS パス・Origin 不一致 | 操作，選択更新，旧版への再送がそれぞれ0件．正常接続は維持． |
| A03 | 1人が MH1 と MH2 に接続して MH1 にうなずき1回．別人が同じ表示名を使用 | MH1 はサービス1回・TCP 1行，MH2 は0回．本人以外の要求を拒否． |
| A04 | 許可なし，2人同時申請，古い申請への承認，別人の返却，正当な引継ぎ | 同時所有者は最大1人．旧所有者の入力0件．承認前・期限後に動作しない． |
| A05 | 通話のみ Close し WSS は維持．再 Call，遅延した旧 Close，通知の欠落，中断，Gateway 再起動 | 通知受理で失効．通知欠落時は生存期限で失効．新規承認まで送信0件．旧 Close は新しい通話へ作用しない． |
| A06 | 同一 `id` の二重受信，処理中の重複，同一 ID の内容変更，逆順，期限境界，時計差不明 | 二重実行0件．TTL 500 ms・経過400 ms・誤差100 ms の入力も拒否． |
| A07 | `dry_run`，`NG`，サービス消失，4行の3行目でタイムアウト，送信中に失効 | 既定は送信0件．タイムアウト時は `unknown`，成功2行，失敗位置2，4行目0件．再試行と推測した完了通知0件． |
| A08 | 接続直後・復旧後の再同期，結果と古い状態の遅延到着 | 現在の能力・状態・枠が復元され，旧 revision と結果で画面が巻き戻らない． |
| A09 | 映像開始前のバイナリ，VP8/VP9 × Opus 有無，断片分割，開始準備の遅延，キュー上限超過 | 早過ぎるデータは拒否．正常4条件で `bgr8` を配信中に取得．過負荷時は該当映像だけを停止． |
| A10 | 2カメラ入替え，操作者映像，公開 ID の変更，再接続，解像度変更 | 他のカメラや操作者の映像を誤選択しない．再確認前の古い選択枠による動作0件． |
| A11 | `human_id=17, unique_id=3` の消失・再利用，余白クリック，鏡像，画面外でドラッグ終了 | `targethuman=3` を選ぶ．同じ番号の別人へ追従せず，左上への誤指示0件． |
| A12 | 質問 A の取消後に B を発行し，A の回答・取消が遅れて届く | B は残り，遅延回答の副作用0件．発話無効時は操作候補と音声出力0件． |
| A13 | 正式な launch で制御・映像を同時起動．通信断と大きな映像負荷を投入 | 証明書引数が両経路に届き，制御失効と映像停止を独立して確認．遅延・CPU・メモリが配備許容値内． |
| A14 | v1 のみ，v2 のみ，混在，v1 への復旧 | v1 の比較データ保持，版違いで実行0件，二重起動0件．WorldTracker の既存差分が作業前と同じ． |

**検証記録**　A01 を両言語で自動化．A02〜A14 は模擬試験で確認した条件と配備先で残る条件を[検証手順](RUNBOOK.md)に記載する．

<a id="catalog-tests"></a>
### 環境別の動作一覧の受入試験（実施範囲は RUNBOOK 参照）

| ID | 入力・障害 | 合格条件 |
| --- | --- | --- |
| A15 | 新旧の共通例，未知キー，種別欠落，両 ID の欠落，任意の名前や Unity JSON の追加 | 両言語の受理・拒否が一致．旧40型を維持．形式異常で動作送信0件． |
| A16 | シーン組込み・基本・環境・個体の登録，`+` 入りの名前，一時アクション，旧 Unity | `getmotions` と `getactions` の登録を反映．一時定義は表示せず，未対応応答と空一覧を区別． |
| A17 | 同種・異種の同名，許可外，改行・`;`・`/`，動作名の直接指定 | 同種の曖昧な項目と禁止された項目の実行0件．異種は別 ID で区別． |
| A18 | 0，1，32，33，171，4,096，4,097件と多バイト表示名．ページ重複・欠落・古い応答 | 各メッセージが上限以内．正常時に総数と一意な表示件数が一致．上限超過や不整合で部分一覧を有効化しない． |
| A19 | 閲覧者の取得・検索・選択，権限なし，返却後，別人，期限切れ，`dry_run` | 認証済み閲覧者は取得可能．全条件で動作サービス呼出0件．実行拒否は元 ID に対応． |
| A20 | 許可後のモーションとアクション，二重受信，連打，別機体への同名操作，`NG`・タイムアウト | 正しい機体で `playmotion=nod` または `playaction=handsup` が1行．他機体への誤送信0件．最終結果は1件．失敗・結果不明の再送0件． |
| A21 | ページ途中，選択後，受理後の送信直前で環境変更・登録名の追加・削除・再起動 | 旧選択を破棄し未送信の旧動作は0行．旧世代を拒否．環境交代時は再承認し，新世代の選択だけが有効． |
| A22 | 照会の分割受信・無応答，旧版の未対応応答，`Iam` 不一致，復旧，照会中の切断 | 部分取得と全停止を区別．未確認の動作0件．制御の生存監視と失効を継続し，復旧時に古い操作を再現しない． |
| A23 | 新旧 O・R・G，v1，一覧無効化，2台で同時取得，映像なし | 未対応の経路では従来の接続・操作を維持．宛先混同0件，一覧経由の旧形式再送0件． |
| A24 | `N2H.reception` で `nod`，`handsup`，`bothhand_base` を実行後，`N2H.teleope` へ切替 | うなずき・挙上・復帰を関節状態で確認．検証時と同じ定義なら切替後に `handsup` は消え，`bothhand_base` は再承認後に新 ID のみで実行可能．WorldTracker の差分は試験前後で同一． |
| A25 | 登録 → 再接続 → 実行 → 登録解除，機体・環境変更，保存失敗 | 再接続後も登録済みの名前だけを復元し新 ID で1回送信．登録操作の送信0件．他環境に混在しない． |

### 既存試験の再現

`ninjutsu` のルートで既存の依存が導入済みの場合，以下で v1 の正常系を確認する．v2 用に送信先2台・操作者2人のテストを追加し，ローカル通信と実際の Room で別々に検証する．

```bash
npm run typecheck
npm test
npm run test:e2e
```

WSL `WorldTracker-22.04` のユーザー `erica` の例．既存の WorldTracker をビルド済みとし，別業務で使っていない ROS ドメインを選ぶ．以下は v1 の比較基準．v2 の試験で同じテスト用 TCP 受信器，一時証明書，空きポートを再利用する．

```bash
cd ~/ros2_ws
source /opt/ros/humble/setup.bash
source install/local_setup.bash
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=187 PYTHONDONTWRITEBYTECODE=1
repo=src/TeleExistence_ROS2
packages=(teleexistence_interfaces teleexistence browser_media_bridge teleexistence_bringup)
colcon build --base-paths "$repo" --symlink-install --packages-select "${packages[@]}"
source install/setup.bash
colcon test --base-paths "$repo" --packages-select "${packages[@]}" --return-code-on-test-failure
colcon test-result --test-result-base build/teleexistence --verbose
for stage in p0 control video vision recognition
do
  timeout 65 python3 "$repo/tools/${stage}_probe.py" || break
done
```

<a id="rollout"></a>
## 4. V2-6　導入判定と切り戻し

| 操作者 | ロボット側 | 受信側 | 判定 |
| --- | --- | --- | --- |
| 旧版・新版の v1 | v1 | v1 | 従来どおりの経路．v2 の排他・結果通知を保証しない． |
| v2 | v2 | v2 | 版合意と通話確定後に操作申請可能． |
| v1・v2 の不一致 | 任意 | 任意 | 不一致の制御経路では指令0件．接続前に両端で版を明示選択する． |
| v2 | 制御 v2・映像 v1 | 制御 v2・映像 v1 | 移行試験のみ．配信世代を検証できないため，映像由来の選択を無効にして単発操作だけを確認する． |

1. **準備**　v1 の両リビジョン，設定，WSS URL，カメラ対応，サービス提供元，停止担当を記録する．受入前に v1 の同条件の遅延・停止時間を測り，現場で許容する上限を決める．
2. **隔離確認**　ローカルの2ブラウザと模擬 Unity で A01〜A12 を再現．実アプリの制御・映像を同時起動し，既定の無許可・`dry_run` を確認．設定が揃った機能だけ能力通知に含める．
3. **通話確認**　専用 Room で実 SkyWay の参加・退室・復帰と認証済みの参加者対応を検証する．実機出力を無効にした Unity で表示・動作名・回数を別に確認する．通常の配信先へ旧系と新系を同時接続しない．
4. **限定導入**　停止手段を確認後に1台・1人から開始し，カメラ，機体，操作者を順に増やす．A13〜A14 の結果と機体ごとの承認を残す．未実施・能力対象外・合格を区別する．
5. **復旧**　誤宛先，二重実行，失効漏れ，許容値超過，必須機能の欠落で中断．操作権を解除して機体の停止を確認し，v2 の送信元・受信側を終了する．旧設定を両端に復元し，旧版の WSS と画像発行元が各1つであることを確認する．再許可前の送信0件と旧版の単発操作を確認する．自動降格や未処理操作の再送は禁止．

試験記録にはプロトコル版，両コミット，通信方式，試験 ID，機体，匿名化した相関 ID，件数，結果コード，受理・応答遅延の中央値と95パーセンタイル，切断検出時間，最後の送信時刻，機体の停止確認時刻を残す．時刻同期が不確実な環境では同一端末内の区間で測る．秘密鍵，資格情報，映像，発話・回答本文は含めない．
