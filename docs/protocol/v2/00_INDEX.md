# 00　通信プロトコル v2 の読み方

[全体の資料案内](../../README.md) ｜ [影分身の操作手順](../../01_USER_GUIDE.md#connect)

## N2H.receptionで接続を確かめる

1. [起動と検証](RUNBOOK.md) でロボット側ブラウザと TeleExistence_ROS2 の接続，操作者側の設定を確認する．
2. [Room共有・人物再生・視線操作](GAZE.md) で対象環境の設定とシーン配信を確認する．Room共有と手動承認では操作開始の手順が異なる．
3. [3DViewer](../../01_USER_GUIDE.md#viewer) と [動作ホイール](../../01_USER_GUIDE.md#wheel) で画面と動作を確認する．

## 通信を変更する

1. [共通仕様](SPEC.md) でメッセージの向き，期限，応答と互換性を確認する．
2. [JSONスキーマ](schema.json) と [通信例](examples.json) で送受信するデータを確認する．
3. [実装計画と受入条件](IMPLEMENTATION_PLAN.md#tests) → [検証手順](RUNBOOK.md) の順に試験する．

`SPEC.md`，`IMPLEMENTATION_PLAN.md`，`schema.json`，`examples.json` は TeleExistence_ROS2 と同じ相対パスで照合するため，ファイル名を維持している．
