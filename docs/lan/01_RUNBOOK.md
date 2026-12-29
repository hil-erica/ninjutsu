# LAN 直接接続の起動手順

[影分身 統合操作マニュアル（画面付き）](../01_USER_GUIDE.md)　配布ZIPでは、展開先の `USER_GUIDE.html` を開くとオフラインでも読めます。

## 閉域 LAN に持ち込む前

1. 配布 PC で npm ci を実行する。Windows の Node.js 22.13 以降、PowerShell 7 が必要。使う Node.js と同じ版の公式 LICENSE のパスを環境変数 NODE_LICENSE_FILE に指定し、npm run lan:pack を実行する。artifacts に Zip と SHA-256 が出力される。
2. ロボット PC で Zip を書き込み可能な専用フォルダーに展開する。Chrome、ROS 2 の既存環境と対象のアプリケーションを確認する。Zip に node.exe と ws が含まれ、現地で npm install は不要。操作者 PC はブラウザと証明書の信頼設定だけでよい。
3. サーバーのアドレスと Room を決め、展開先で「init-lan.bat 192.168.10.20 reception」のように実行する。アドレス省略時は同じ PC 用の 127.0.0.1。初回に lan.private.json を生成する。既存のファイルは上書きしない。
4. 接続名または IP を SAN に含むサーバー証明書チェーンを lan.cert.pem、対応する秘密鍵を lan.key.pem として展開先の直下に置く。両 PC で発行元を信頼させる。秘密鍵と lan.private.json はロボット PC の運用担当者だけが読める場所に保管し、配布や Git 登録をしない。
5. 既定では同じ Room に入れる全員が操作できる。共有 LAN では接続元を制限し、必要に応じて server.rooms 内の key に参加キーを設定する。robot.token と server.rooms 内の robots の token は自動生成済み。操作者に渡さない。
6. ロボット PC への TCP 8443 と、端末間の WebRTC 通信を許可する。Wi-Fi は端末分離のないネットワークを使う。外部 STUN/TURN は使わない。制御、映像 WSS と 4196 のランチャーはループバック限定とする。

## 起動と終了

- ロボット側では既存の ROS 2 制御系を起動しておく。Room は v2_room、機体名 N2H は robot_id と一致させる。許可 Origin は http://127.0.0.1:4196。制御先は wss://127.0.0.1:8000/v2/control。Room 共有時の設定は v2_access が room。LAN 内の時刻同期と 100 ms 以内の時計差を確認する。
- 同じ機体の既存の SkyWay セッションを終了する。通常は start-lan.bat。起動済みの MiracleHuman ウィンドウを配信する場合は start-lan-unity.bat。開いたロボット画面でメディアを確認し Ready を押す。Unity は共有対象のウィンドウを選ぶ。カメラやマイクを利用する場合は機器を取得して使用をチェックする。制御 WSS の自動接続には約 10 秒かかる。通信モニターの open を確認する。
- 操作者は表示された URL（例 https://192.168.10.20:8443/）を開き、LAN 直接接続、User ID（例 operator）、Room ID、相手 robot を確認して Ready。連絡先で Call し、操作設定で「接続」を押す。「操作可能」になったら視線や動作を選択する。操作者側 PC のマイク・映像送信は任意。設定はブラウザの Origin ごとに別管理となる。
- 終了は操作を止め、Close、退出の順に行う。ロボットタブも終了し stop-lan.bat でこのフォルダーのサーバーを停止する。ROS 2 や Unity の起動・停止は配備側で行う。SkyWay に戻す場合は既存の起動手順を使う。
- この Zip は影分身とシグナリング用。N2H.reception の人物再生、Unity の投影行列取得、動作カタログ等は別途既存の ROS 2 配備設定を使う。

## 複数機体と障害時

- サーバーを独立配置する場合は start-lan-server.bat と各機体の start-lan-robot.bat を使う。サーバー側の robots に各機体の user、robotId と固有の token を登録する。各機体の lan.private.json には対応する robot セクションだけを配り、robot.server に共通の wss://接続先:8443/lan/v1 を指定する。他の機体の登録情報は配布しない。
- Ready が失敗する場合は証明書、server.origins、server.robotOrigins、Room、機体登録、ユーザー名重複を確認。起動チケットは 120 秒・1 回限り。ロボット画面を再読み込みした場合はランチャーから起動し直す。
- 入室できても通話できない場合は Wi-Fi の端末分離、端末間 UDP、名前解決を確認。通信復旧後は再 Call して「接続」を押す。操作が失敗した場合は機体状態を確認する。古い指令は自動再送されない。
- 起動時の EADDRINUSE はポート競合、ENOENT は設定や証明書のファイル不足を確認。異常終了後に lan.running が残った場合、記載された PID がこの構成の実行中のサーバーでないことを確認してからそのファイルだけを除く。
