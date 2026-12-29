# LAN 直接接続の起動手順

[影分身 統合操作マニュアル（画面付き）](../01_USER_GUIDE.md)　配布ZIPでは，展開先の `USER_GUIDE.html` を開くとオフラインでも読める．

## 閉域 LAN に持ち込む前

1. Windows の配布 PC で Node.js 22.13 以降と PowerShell 7 を用意し，`ninjutsu` のリポジトリ直下で `npm ci` を実行する．使う Node.js と同じ版の公式 `LICENSE` のパスを環境変数 `NODE_LICENSE_FILE` に指定し，`npm run lan:pack` を実行する．`artifacts/` に ZIP と SHA-256 が出力される．
2. ロボット PC で Zip を書き込み可能な専用フォルダーに展開する．Chrome，ROS 2 の既存環境と対象のアプリケーションを確認する．Zip に node.exe と ws が含まれ，現地で npm install は不要．操作者 PC はブラウザと証明書の信頼設定だけでよい．
3. サーバーのアドレスと Room を決め，展開先で「init-lan.bat 192.168.10.20 reception」のように実行する．アドレス省略時は同じ PC 用の 127.0.0.1．初回に lan.private.json を生成する．既存のファイルは上書きしない．
4. 接続名または IP を SAN に含むサーバー証明書チェーンを lan.cert.pem，対応する秘密鍵を lan.key.pem として展開先の直下に置く．両 PC で発行元を信頼させる．秘密鍵と lan.private.json はロボット PC の運用担当者だけが読める場所に保管し，配布や Git 登録をしない．
5. 既定では同じ Room に入れる全員が操作できる．共有 LAN では接続元を制限し，必要に応じて server.rooms 内の key に参加キーを設定する．robot.token と server.rooms 内の robots の token は自動生成済み．操作者に渡さない．
6. ロボット PC への TCP 8443 と，端末間の WebRTC 通信を許可する．Wi-Fi は端末分離のないネットワークを使う．外部 STUN/TURN は使わない．制御，映像 WSS と 4196 のランチャーはループバック限定とする．

## 起動と終了

- ロボット側では既存の ROS 2 制御系を起動しておく．`lan.private.json` の Room は ROS 2 の `v2_room`，機体 ID は `robot_id` と一致させる．初期設定の機体 ID は `N2H`．別の機体を使う場合は，`robot.robotId` と該当する `server.rooms[].robots[].robotId` の両方を変更する．
- 許可 Origin は `http://127.0.0.1:4196`，制御先は `wss://127.0.0.1:8000/v2/control`．Room 共有時は `v2_access` を `room` に設定する．LAN 内の時刻同期と 100 ms 以内の時計差を確認する．
- 同じ機体の既存の SkyWay セッションを終了する．通常は start-lan.bat．起動済みの MiracleHuman ウィンドウを配信する場合は start-lan-unity.bat．開いたロボット画面でメディアを確認し Ready を押す．Unity は共有対象のウィンドウを選ぶ．カメラやマイクを利用する場合は機器を取得して使用をチェックする．制御 WSS の自動接続には約 10 秒かかる．通信モニターの open を確認する．
- 操作者は表示された URL（例 https://192.168.10.20:8443/）を開き，LAN 直接接続，自分のユーザー ID（例 `operator`），Room ID，相手のユーザー ID（例 `robot`）を確認して Ready．連絡先で Call し，操作設定で「接続」を押す．「操作可能」になったら視線や動作を選択する．操作者側 PC のマイク・映像送信は任意．設定はブラウザの Origin ごとに別管理となる．
- 終了は操作を止め，Close，退出の順に行う．ロボットタブも終了し stop-lan.bat でこのフォルダーのサーバーを停止する．ROS 2 や Unity の起動・停止は配備側で行う．SkyWay に戻す場合は既存の起動手順を使う．
- この Zip は影分身とシグナリング用．人物再生，Unity の投影行列取得，動作カタログ等は，使用する機体・環境に合わせて ROS 2 側で設定する．

<a id="gaze-test"></a>

## N2H.reception の視線追従を別 PC から確認する

[2 台の作業分担と結果の見方](04_VERIFICATION.md#gaze-flow)を先に確認する．別 PC での実測は未実施．専用の Windows ローカルデバッグ環境で行い，実機への出力は使わない．試験用スクリプトはリポジトリの `scripts/lan` 内にあり，通常の LAN 配布 ZIP には含まれない．

1. **ロボット PC** で `npm ci`，`npm run build` を初回または更新時に実行する．既存の N2H.reception ランチャーと ROS 2 の人物再生，[視線追従設定](https://github.com/hil-erica/TeleExistence_ROS2/blob/main/docs/protocol/v2/GAZE.md)が必要．既定は `D:\Workspace\N2H-reception`，WSL の `WorldTracker-22.04`，ユーザー `erica`，ROS ドメイン 187．制御設定は `v2_human_tracking`，`v2_scene.world` を有効にする．
2. 両 PC を同じ LAN に置き，時刻を合わせる．TCP 8443 と端末間 WebRTC の疎通が必要．[Start-Gaze.cmd](../../scripts/lan/Start-Gaze.cmd) をロボット PC で起動する．通常の N2H SkyWay セッションがあれば試験中だけ停止する．複数の LAN がある場合や接続元を絞る場合は，リポジトリ直下で下記を実行する．アドレスは例．
3. コンソールの `Operator launcher` に表示された **今回の N2H-Operator.cmd だけ** を，信頼できる方法で操作者 PC に渡す．起動後最長 30 分間有効な参加情報を含むため，共有場所への公開や Git 登録はしない．TLS 秘密鍵とロボットの登録トークンは含まれない．
4. **操作者 PC** でこのファイルを開く．Chrome または Edge の専用プロファイルで今回のサーバー公開鍵だけを指定する．OS の証明書ストアは変更しない．LAN 入室，通話，映像受信，操作設定，3DViewer，顔・左手・右手の選択と解除が自動で進む．結果表示まで約 1 分，手動操作や最小化は避ける．人物消失時は別人に切り替えず中断する．
5. 操作者のウィンドウを閉じる．終了後は渡したファイルを破棄する．ロボット側の `artifacts/lan-gaze-<時刻>/` に `events.log`，`ros.log`，`poses.json`，完走時の `result.json` が残る．試験中止時はロボット PC のこのフォルダーに `stop.flag` を作る．終了または 30 分経過で試験サーバーが停止し，起動時に一時停止した SkyWay セッションは新しい Room で起動し直す．

```powershell
.\scripts\lan\start-gaze.ps1 -Address 192.168.10.20 -OperatorIP 192.168.10.21
```

同一 PC の予行演習には `.\scripts\lan\start-gaze.ps1 -Rehearse` を使う．専用の操作者ブラウザもこの PC で自動起動して終了する．通常の別 PC 試験ではホスト自身のアドレスからは参加できない．`differentHost` は接続元アドレスの判定なので，物理的に別の PC を使ったかは試験構成と合わせて記録する．

`ok` は試験用の目安．直接接続の ICE 候補，データチャネル，受信映像の更新，3 部位の開始・解除各 1 回と各 4 行の送信結果，左右眼の角度差を確認する．各眼について選択後 1.3 秒から解除までに 50 標本以上で中央値 1° 以下，解除後 0.55～2.61 秒に 15 標本以上で中央値が 0.25° 超増加することを求める．解除後も人が同方向にいる場合は判定が保留になることがある．実機の精度保証や LAN-7 全体の合格基準ではない．

## 複数機体と障害時

- サーバーを独立配置する場合は start-lan-server.bat と各機体の start-lan-robot.bat を使う．サーバー側の robots に各機体の user，robotId と固有の token を登録する．各機体の lan.private.json には対応する robot セクションだけを配り，robot.server に共通の wss://接続先:8443/lan/v1 を指定する．他の機体の登録情報は配布しない．
- Ready が失敗する場合は証明書，server.origins，server.robotOrigins，Room，機体登録，ユーザー名重複を確認．起動チケットは 120 秒・1 回限り．ロボット画面を再読み込みした場合はランチャーから起動し直す．
- 入室できても通話できない場合は Wi-Fi の端末分離，端末間 UDP，名前解決を確認．通信復旧後は再 Call して「接続」を押す．操作が失敗した場合は機体状態を確認する．古い指令は自動再送されない．
- 起動時の EADDRINUSE はポート競合，ENOENT は設定や証明書のファイル不足を確認．異常終了後に lan.running が残った場合，記載された PID がこの構成の実行中のサーバーでないことを確認してからそのファイルだけを除く．
