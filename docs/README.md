# 影分身のドキュメント

[プロジェクト概要と模擬操作](../README.md) ｜ [初回の操作チェックリスト](00_INDEX.md) ｜ [症状から探す](01_USER_GUIDE.md#help)

新しい Windows PC で開発する場合は [00　Git・Node.js・npm の導入から模擬操作まで](00_WINDOWS_SETUP.md) → [Unity 連携の配置・起動](RECEPTION.md#install) の順に進む．[npm が見つからない場合](00_WINDOWS_SETUP.md#npm-path)は，クローン済みのソースをそのまま使える．

## 操作する

初めてなら [模擬操作](../README.md#quick-start)で[転送結果](01_USER_GUIDE.md#local-check)を確認し，[開始と終了の順序](00_INDEX.md#操作する)を見てから [01　統合操作マニュアル](01_USER_GUIDE.md) に進む．接続済みなら現在の画面から読み進める．

| いまの状態 | 読む順序 |
| --- | --- |
| 起動前 | [起動方法](01_USER_GUIDE.md#start) → [機器と入室](01_USER_GUIDE.md#setup) → [通話と操作接続](01_USER_GUIDE.md#connect) |
| 映像を受信中 | [映像と音声](01_USER_GUIDE.md#video) → [3DViewer で人物の顔・手を選ぶ](01_USER_GUIDE.md#viewer) → [投影と画角](01_USER_GUIDE.md#camera) |
| 動作を割り当てたい | [動作の登録](01_USER_GUIDE.md#catalog) → [二重動作ホイール](01_USER_GUIDE.md#wheel) → [表情と動作セット](01_USER_GUIDE.md#performance) |
| PC や接続方式を変更する | [機体・環境別の動作設定を JSON で移す](01_USER_GUIDE.md#profiles) |
| 作業を終える | [録画・配信の保存と停止](01_USER_GUIDE.md#tools) → [追従解除・動作停止・退出](01_USER_GUIDE.md#stop) |

## 接続環境を準備する

「どこから画面を開くか」と「どう通話するか」を分けて決める．GitHub Pages は静的ファイルの配布先である．SkyWay の通話も，LAN 内の直接接続も，ロボット側で操作指令を中継する環境が必要になる．

```mermaid
flowchart TD
    A{"目的"} -->|"画面を練習"| B["ローカル確認・模擬相手"]
    A -->|"相手と通話"| C{"接続方法"}
    C -->|"SkyWay を使う"| D["配備済みの URL または Windows 版"]
    C -->|"閉じたネットワーク"| E["LAN 版の HTTPS サーバー"]
    D --> F["入室と Call"]
    E --> F
    F --> G["操作設定で機体に接続"]
    G --> H["視線・動作・映像配信"]
```

| 構成 | 最初に読む資料 | 続けて確認する項目 |
| --- | --- | --- |
| Windows 配布版 | [02　展開と起動](02_LOCAL.md) | [機器の確認](02_LOCAL.md#まずカメラとマイクをこの-pc-内で確認する) ・ [通信モニター](02_LOCAL.md#送信枠と通信モニターの読み方) |
| GitHub Pages | [03　公開設定と更新](03_PAGES.md) | [ロボット側 PC の接続試験](ROBOT_TRIAL.md) |
| 閉域 LAN | [LAN 01　配布と起動](lan/01_RUNBOOK.md) | [別 PC で視線を試す](lan/01_RUNBOOK.md#gaze-test) ・ [LAN 04　検証済みの範囲](lan/04_VERIFICATION.md) |
| 専用起動環境の移行 | [公開スクリプトの配置と非公開設定の移行](RECEPTION.md) | [起動 BAT のサンプル](../scripts/reception/start-skyway-debug.example.bat) ・ [動作設定の JSON](01_USER_GUIDE.md#profiles) |
| ROS 2 と Unity | [通信 v2 の読み方](protocol/v2/00_INDEX.md) | [起動と検証](protocol/v2/RUNBOOK.md) → [人物再生と視線追従](protocol/v2/GAZE.md) |

## 開発・検証する

[開発指針](../AGENTS.md) で維持する挙動を確認し，[変更別の回帰試験](DEVELOPMENT.md#regression)を選ぶ．過去の測定値と[現在の評価条件](THREE_VIEWER.md#evaluation)は区別する．

| 目的 | 読む順序 |
| --- | --- |
| 開発環境で試す | [開発・試験・配布コマンド](DEVELOPMENT.md) → [UI の対応範囲](UI_PARITY.md) |
| 全体設計と進捗を追う | [10　移行設計](10_DESIGN.md) → [11　実装計画](11_IMPLEMENTATION_PLAN.md) → [12　実装・検証記録](12_PROGRESS.md) |
| 3D 表示を変更する | [座標変換・カプセル選択・投影・負荷測定](THREE_VIEWER.md) |
| 通信 v2 を変更する | [仕様](protocol/v2/SPEC.md) → [スキーマ](protocol/v2/schema.json) ・ [通信例](protocol/v2/examples.json) → [実装計画と受入試験](protocol/v2/IMPLEMENTATION_PLAN.md#tests) |
| LAN 接続を変更する | [LAN 02　仕様](lan/02_SPEC.md) → [LAN 03　実装計画](lan/03_IMPLEMENTATION_PLAN.md) → [LAN 04　検証記録](lan/04_VERIFICATION.md) |
| 旧版との接続を検証する | [P0　比較環境](P0.md) → [互換性の判定基準](COMPATIBILITY.md) → [P8　移行判定](P8.md) → [試験用ローカル受信器](LOCAL_RECEIVER.md) |

**旧版のロボット側を含む移行は保留中**．旧版では Close 後も購読が残り，全員宛ての指示が転送される場合がある．[組み合わせごとの制約と復旧手順](P8.md)を確認する．

## 旧版 Ninjutsu2 の調査資料

[比較基準のソース](https://github.com/hil-erica/hil-erica.github.io/tree/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2) に対する調査記録である．以下の資料で「現行」と呼ぶものは調査時点の Ninjutsu2 を指す．

[構成と画面](current/README.md) → [通信仕様](current/protocol.md) ・ [v1 通信例](compatibility/v1-samples.json) → [既知の問題](current/findings.md) → [検証記録](current/verification.md)
