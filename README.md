# ninjutsu（影分身）

## Overview

影分身は，ブラウザで映像と音声を受け取りながら，ロボットや Unity 上のアバターを遠隔操作する Web アプリケーションである．
操作者は受信映像や 3DViewer で視線の対象を選び，動作ホイールから表情や身振りを送れる．
現在は検証版であり，[旧版を含む実環境への切替](docs/P8.md)は保留中である．

![3DViewer で人物を選び，動作ホイールの外周から基本姿勢を選択する画面](docs/manual/images/wheel-viewer.png)

## Architecture

通信 v2 では，操作者とロボット側のブラウザを SkyWay または LAN 直接接続で結ぶ．ロボット側から ROS 2 に送る制御と映像は別接続である．

```mermaid
flowchart LR
    O["操作者のブラウザ"] <-->|"映像・音声・操作"| R["ロボット側のブラウザ"]
    R <-->|"制御・シーン情報"| T["TeleExistence_ROS2"]
    R -->|"映像配信（任意）"| T
    T -->|"指令"| W["WorldTracker"]
    W -->|"人物・物体"| T
    W -->|"指令・人物情報"| M["MiracleHuman"]
```

## Quick Start

Windows 10 / 11，Chrome，Node.js 22.13 以上と npm を使う．**初めての PC は [Git，Node.js と npm の導入から起動まで](docs/00_WINDOWS_SETUP.md)** を参照する．[npm が認識されないとき](docs/00_WINDOWS_SETUP.md#npm-path)もここで確認できる．

最初は実機や制御ブリッジに接続せず，SkyWay の鍵も不要な模擬操作を試す．リポジトリ直下で実行する．

```powershell
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

開発サーバーが自動で開く画面では入室せず，次の模擬操作用リンクを使う．**ローカル確認は 1 台の PC で画面と転送を試すモード**である．LAN 内の相手と通話するときは [LAN 直接接続版](docs/lan/01_RUNBOOK.md) を使う．

1. [ローカル確認を開く](http://127.0.0.1:5173/kagebunshin.html?mode=local&myuserid=operator&myroomid=demo&remoteuserid=robot&teleopemode=true)．「ローカル確認」，相手 `robot`，映像操作オンを確認して **Ready** を押す．
2. 入室後に **Call** を押し，模擬映像を 1 回クリックする．[画面下の表示例](docs/01_USER_GUIDE.md#local-check)のように `robot` の件数が 1 件増えれば成功．
3. **Close** → **退出** の順に操作し，ターミナルで **Ctrl+C** を押してサーバーを止める．

**実機を使う前に** [接続前の確認](docs/ROBOT_TRIAL.md)を行い，操作対象と現場の停止方法を確認する．Room 共有時は通話した参加者全員が操作できる．[追従解除・動作停止・切断](docs/01_USER_GUIDE.md#stop)は実機の非常停止を保証しない．

## Documentation

- [資料一覧](docs/README.md) ・ [00 初回のチェックリスト](docs/00_INDEX.md) → [01 画像付き操作マニュアル](docs/01_USER_GUIDE.md)
- [3DViewer](docs/01_USER_GUIDE.md#viewer) ・ [二重動作ホイール](docs/01_USER_GUIDE.md#wheel) ・ [設定の JSON 移行](docs/01_USER_GUIDE.md#profiles)
- [Windows ローカル版](docs/02_LOCAL.md) ・ [GitHub Pages](docs/03_PAGES.md) ・ [LAN 直接接続](docs/lan/01_RUNBOOK.md) ・ [ROS 2 と通信 v2](docs/protocol/v2/00_INDEX.md)
- [Unity 連携の起動設定を別 PC へ移す](docs/RECEPTION.md) ・ [起動スクリプトと設定サンプル](scripts/reception/)
- [開発・配布と回帰試験](docs/DEVELOPMENT.md) ・ [開発指針](AGENTS.md)

## License

本プロジェクトのライセンスは未確認．依存ライブラリのライセンスは各配布元の表記を参照する．
