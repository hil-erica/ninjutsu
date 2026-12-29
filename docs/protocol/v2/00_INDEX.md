# 00　通信プロトコル v2 の読み方

[全体の資料案内](../../README.md) ｜ [影分身の操作手順](../../01_USER_GUIDE.md#connect)

## 通話と機体への接続を確かめる

1. [起動と検証](RUNBOOK.md) でロボット側ブラウザと TeleExistence_ROS2 の接続，操作者側の設定を確認する．
2. 配備先の方式に合わせて [通話と操作接続](../../01_USER_GUIDE.md#connect) を確認する．Room 共有と手動承認では操作開始の手順が異なる．視線追従を試す場合は，[人物再生とシーン配信の設定例](GAZE.md)を参照する．
3. [3DViewer](../../01_USER_GUIDE.md#viewer) と [動作ホイール](../../01_USER_GUIDE.md#wheel) で画面と動作を確認する．

## 通信を変更する

1. [共通仕様](SPEC.md) でメッセージの向き，期限，応答と互換性を確認する．
2. [JSONスキーマ](schema.json) と [通信例](examples.json) で送受信するデータを確認する．
3. [実装計画と受入条件](IMPLEMENTATION_PLAN.md#tests) → [検証手順](RUNBOOK.md) の順に試験する．

`SPEC.md`，`IMPLEMENTATION_PLAN.md`，`schema.json`，`examples.json` は TeleExistence_ROS2 と同じ相対パスで照合するため，ファイル名を維持している．
