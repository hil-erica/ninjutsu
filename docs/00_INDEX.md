# 00　初回の操作チェックリスト

[ドキュメント一覧](README.md) ｜ [画面付き操作マニュアル](01_USER_GUIDE.md) ｜ [困ったとき](01_USER_GUIDE.md#help)

初めて使うときは，実機をつながずに [README の模擬操作](../README.md#quick-start)で[画面下の転送件数](01_USER_GUIDE.md#local-check)を確認する．以下はシーンを配信する v2 環境での手順である．

## 環境を準備する

- [ ] 実機を使う場合は，現場での停止方法を確認した．
- [ ] [接続構成](README.md#接続環境を準備する)を選んだ．[起動方法](01_USER_GUIDE.md#start)と相手のユーザー ID，Room，操作する機体を確認した．
- [ ] [初期設定](01_USER_GUIDE.md#setup)で送信する機器を確認した．Room 共有時に誰が操作するかを決めた．

## 操作する

![Room 共有で開始する順は Ready，Call，接続．終了は追従や動作を止め，録画・配信を停止して保存し，切断，Close，退出の順](assets/connection.svg)

*図1　Room 共有での開始と終了．上段は左から，終了時の下段は右から読む．*

| 順序 | 画面で行うこと | 次に進む目安 |
| --- | --- | --- |
| 1 | [入室と通話](01_USER_GUIDE.md#connect) | Ready の後に相手へ Call し，受信映像が動く |
| 2 | [操作設定で接続](01_USER_GUIDE.md#connect) | 対象機体に「操作可能」と表示される |
| 3 | [3DViewer で視線を送る](01_USER_GUIDE.md#viewer) | 人物を選んで視線を確認し，「選択解除」で追従が止まる |
| 4 | [動作を登録](01_USER_GUIDE.md#catalog)して[ホイール](01_USER_GUIDE.md#wheel)で実行 | 戻す動作も含めて割り当て，映像で結果を確認できる |
| 5 | [操作を終了](01_USER_GUIDE.md#stop) | 動作・録画・配信を止め，切断・退出した |

映像だけを受け取れる場合は，[接続状態の確認表](01_USER_GUIDE.md#help)で通話と操作接続を別々に確認する．

## 開発・検証する

実機をつながずに人物の追従まで試すには，[N2H.reception の LAN 試験](lan/01_RUNBOOK.md#gaze-test)を使う．同一 PC での予行演習と別 PC からの試験は[検証記録](lan/04_VERIFICATION.md)で区別する．

## 必要なときに参照する資料

- [別の端末へ動作設定を移す](01_USER_GUIDE.md#profiles)
- [開発・試験・配布コマンド](DEVELOPMENT.md)
- [設計・通信仕様・旧版との互換性](README.md#開発検証する)
