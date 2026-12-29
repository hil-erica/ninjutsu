# 00　影分身の資料案内

**初めて操作する方は [01　統合操作マニュアル](01_USER_GUIDE.md#start) から始めてください。** 映像がすでに届いている場合は [操作接続](01_USER_GUIDE.md#connect) に進みます。配布ZIPでは `USER_GUIDE.html` を開いてください。

## 操作する

| 順番 | やること | 次に進む目安 |
| --- | --- | --- |
| 1 | [起動方法を選ぶ](01_USER_GUIDE.md#start) → [初期設定と入室](01_USER_GUIDE.md#setup) | SkyWayまたはLANに参加した |
| 2 | [通話と操作接続](01_USER_GUIDE.md#connect) → [映像と音声](01_USER_GUIDE.md#video) | 相手の映像が動き、操作可能と表示された |
| 3 | [3DViewer](01_USER_GUIDE.md#viewer) → [投影と画角](01_USER_GUIDE.md#camera) | 選んだ人に視線が向き、選択を解除できた |
| 4 | [動作一覧](01_USER_GUIDE.md#catalog) → [動作ホイール](01_USER_GUIDE.md#wheel) → [表情と動作セット](01_USER_GUIDE.md#performance) | よく使う動作と戻す動作を保存した |
| 5 | [発話・共有・録画](01_USER_GUIDE.md#tools) → [終了手順](01_USER_GUIDE.md#stop) | 操作を止めて退出した |

**別PCやGitHub PagesとLANの間で設定を移す**　[10章　動作設定のJSON](01_USER_GUIDE.md#profiles) で、ホイール・登録済み動作・動作セットをまとめて移せます。

途中で困ったら、[症状別の確認表](01_USER_GUIDE.md#help) を開きます。

## 環境を準備する

使用する構成の行を選びます。ローカル版・Pages・LANのすべてを用意する必要はありません。

| 目的 | 読む順序 |
| --- | --- |
| Windowsで手元の機器やSkyWayを試す | [02　Windowsローカル版](02_LOCAL.md) → [01　操作手順](01_USER_GUIDE.md#setup) |
| GitHub Pagesを配布する | [03　Pages設定と公開前の確認](03_PAGES.md) → [01　操作者の起動方法](01_USER_GUIDE.md#start) |
| SkyWayを使えないLANで運用する | [LAN 01　配布と起動](lan/01_RUNBOOK.md) → [LAN 04　確認済みの範囲](lan/04_VERIFICATION.md) |
| ROS 2とUnityを接続する | [v2の資料案内](protocol/v2/00_INDEX.md) → [起動と検証](protocol/v2/RUNBOOK.md) → [人物再生と視線](protocol/v2/GAZE.md) |

## 開発・検証する

- 全体像は [10　移行設計](10_DESIGN.md) → [11　実装計画](11_IMPLEMENTATION_PLAN.md) → [12　実装・検証記録](12_PROGRESS.md) の順です。
- 通信の変更は [v2の資料案内](protocol/v2/00_INDEX.md) から、閉域網の変更は [LAN 02　仕様](lan/02_SPEC.md) → [LAN 03　実装計画](lan/03_IMPLEMENTATION_PLAN.md) → [LAN 04　検証記録](lan/04_VERIFICATION.md) の順に確認します。
- 旧版との比較には [P0 比較環境](P0.md) → [互換性の判定基準](COMPATIBILITY.md) → [P8 移行判定](P8.md) → [ロボット側PCの試験](ROBOT_TRIAL.md) を使います。試験用の[ローカル受信機](LOCAL_RECEIVER.md)の手順もあります。

## 必要なときに参照する資料

[3DViewerと映像投影の詳細](THREE_VIEWER.md) ｜ [旧版との機能差分](UI_PARITY.md) ｜ [旧版の調査記録](current/README.md) ｜ [v1の通信例](compatibility/v1-samples.json) ｜ [リポジトリのトップ](../README.md)
