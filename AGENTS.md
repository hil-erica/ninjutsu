# ninjutsu の開発指針

[影分身の入口](README.md) と [開発・試験手順](docs/DEVELOPMENT.md) を確認する．操作者，ロボット側ブラウザ，ROS 2 受信側のどこを変更するかを先に決める．

## 接続と操作

- [起動設定](src/config/launch.ts) → [接続の準備](src/app/prepare.ts) → [通話セッション](src/session/session.ts) → [操作画面](src/app/workspace.ts) の順で追う．模擬操作は `mode=local`，LAN は `mode=lan` を使う．通常の URL を模擬試験に流用しない．
- [SkyWay](src/adapters/skyway/room.ts) と [LAN](src/adapters/lan/room.ts) の接続処理を分け，共通 UI から同じ操作ができることを維持する．LAN で外部サービスや CDN を必須にしない．
- `v2_access: room` は通話中の参加者が共有する構成，`manual` は申請と承認を行う構成である．宛先，機体 ID，通話相手，セッションの世代を照合する．再接続時に古い入力を再送しない．
- [制御](src/adapters/bridge/control-socket.ts) と [映像](src/adapters/bridge/media-socket.ts) は独立に接続する．通話成立，操作可能，指令受理，実際の反応を別々に確認する．
- [通信 v2 の共通資料](docs/protocol/v2/00_INDEX.md)を変更するときは TeleExistence_ROS2 の対応ファイルと両端の試験を照合する．[旧版の比較資料](tests/p0/source.mjs)を現行仕様に合わせて書き換えない．

## 画面と保存形式

- 受信映像と 3DViewer で同じ人物 ID・追跡世代・部位を選ぶ．補間は表示に限り，対象消失後に以前の ID を追い続けない．投影の有無だけで操作対象が変わらないことを確認する．
- [動作ホイール](src/ui/wheelModel.ts)，[動作セット](src/ui/actionSets.ts)，[JSON](src/ui/actionProfile.ts) は機体・環境の組を維持する．内周・外周と旧形式の移行を確認する．一覧取得，設定読込，プレビューだけで動作を送信しない．
- 本番画面に試験用の操作列を追加しない．UI を変更したときは [操作マニュアル](docs/01_USER_GUIDE.md) の説明と画像，オフライン配布時の表示を確認する．

## 検証と配布

- Node.js の条件と実行可能なコマンドは [package.json](package.json) に従う．[変更別の確認](docs/DEVELOPMENT.md#regression) から最小試験を選び，統合前は影響範囲に応じてビルド，単体試験，ブラウザ試験を行う．
- 操作指令の結合試験は実機系を分離し，通常の Room と試験用の Room を混在させない．模擬通話，実際の SkyWay，同一 PC の LAN，別 PC の LAN，実機試験を区別して報告する．
- 鍵，個別の Room 情報，証明書の秘密鍵，録画や個人情報を含む試験結果をソースや配布物に入れない．[GitHub Pages](docs/03_PAGES.md) は `gh-pages` の検査済み静的ファイルを使う．ソースの更新，配布版の生成，公開を分ける．
