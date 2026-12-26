# ninjutsu — 影分身の移行

[現行の影分身（Ninjutsu2）](https://github.com/hil-erica/hil-erica.github.io/tree/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2) の機能とロボット側の通信仕様を維持し、SkyWay を使った遠隔操作サイトを段階的に整理する。

**開発中の検証版です。** 初期状態はローカル確認。旧サイトの作業ディレクトリ、実ルーム、ロボットを使わずに起動できる。実環境への切替は未実施。

## ロボット側 PC で起動する

**Node.js は不要。** [GitHub Pages の初期設定](docs/PAGES.md) 後に [ロボット用 BAT](https://hil-erica.github.io/ninjutsu/utils/kagebunshin2launcher_robot.bat) をロボット側 PC に保存して実行する。[Setup](https://hil-erica.github.io/ninjutsu/kagebunshin.html) が Chrome で開き、SkyWay 接続が選択される。試験用 Room と認証情報を入力し、Ready を押す。最初は制御 WebSocket を閉じたまま画面の受信件数を確認できる。接続先を確認してから Connect を押す。

[実機検証の手順と BAT の設定](docs/ROBOT_TRIAL.md) ｜ [BAT の配布原本](public/utils/kagebunshin2launcher_robot.bat)

## 開発 PC で起動する

Node.js 22.13 以上と npm を使い、リポジトリ直下から実行する。

```powershell
npm ci
npm run dev
```

[影分身を開く](http://localhost:5173/kagebunshin.html)。User ID に `operator`、Room ID に `demo`、Remote user ID に `A;B` を指定し、映像操作を ON にして Ready を押す。Call で接続し、模擬映像をクリックして転送件数を確認する。2 台に接続した場合、Say・運転モード・Option の送信先は個別または全員宛てを明示して選ぶ。

「模擬要求」で選択中の模擬端末から入力要求を受け取れる。回答後、映像下の「人」を開き「挨拶」で行動選択を試す。映像クリックと行動選択は本文の `remotepeerid` で対象を示す旧形式を維持しており、接続中の他端末にも転送される。送信先選択とは独立している。

機器を使う場合は「get devices」で列挙し、「選択したカメラとマイクを使う」を ON にする。機器名が表示されない場合は許可を求めるボタンを使う。実際のマイクやカメラを有効にした場合、ローカル確認でも録画できる。録画停止後に各 WebM を保存し、タブを閉じる前に保存を確認する。機器や接続設定を変更して再接続すると通話と配信が終了する。「戻る」で現在の接続を維持できる。

実際の SkyWay 接続は、隔離した試験用 Room で接続方法を変更した場合だけ使う。制御 WebSocket の自動接続先を事前に確認する。URL で受け取った認証情報をアドレス欄から取り除いても、最初のリクエストや起動元の記録は消えない。実際の鍵をサンプル、ログ、ソースに記録しない。

**旧版のロボット側を含む構成は移行保留。** 旧版の購読が Close 後も残ると、新版の全員宛て指示も転送されることを模擬試験で確認した。[移行判定](docs/P8.md) に組合せごとの結果と次の検証手順を記載した。

## P8　ロボット側 PC からの検証

旧操作者と新版ロボット側 PC を 1 台ずつ使う。旧操作者からの再 Call では旧購読が残って中継が再開しない場合がある。[組合せごとの実測と復旧手順](docs/P8.md) を参照。

次のコマンドは開発 PC 用。ローカル受信器と ZIP は開発用の選択肢で、Pages からの起動には不要。

| コマンド | 用途 |
| --- | --- |
| `npm run test:p8` | 固定した旧 JS と新版 Chrome の結合試験。Room は模擬、RTCDataChannel と制御 WebSocket は同一 PC 内で通信 |
| `npm run test:p8:media` | 合成機器で録画・配信を別々に試験し、ffprobe と gst-launch-1.0 で復号確認。両コマンドと VP9・Opus 用プラグインが必要 |
| `npm run p8:receiver` | 開発 PC 上でビルドし、127.0.0.1 専用の Web サーバーと転送しない受信器を起動 |
| `npm run p8:pack` | PowerShell 7 で [ローカル受信器](docs/LOCAL_RECEIVER.md) の ZIP と SHA-256 を `artifacts/` に生成 |
| `npm run pages:check` / `npm run pages:stage` | [公開用ファイルの検査と gh-pages の作成](docs/PAGES.md) |

## 検査と配布

```powershell
npm test
npm run test:e2e
npm run build
```

`npm test` は旧版と新版の試験、`npm run test:e2e` は型検査、ビルド、Chrome でのローカル試験を行う。Windows の標準パスにある Chrome を優先し、それ以外では Playwright の Chromium を使う。必要なら `npx playwright install chromium` を実行する。`PW_CHANNEL` でブラウザを変更できる。

Web 公開対象は `dist/` の内容だけ。入口は `kagebunshin.html`。リポジトリ直下、比較用ファイル、端末試験用 ZIP は公開しない。

[旧版の判定基準](docs/P0.md) に P0 の 70 件の内訳を記載した。`legacy` で始まる 14 件は旧版の不具合の再現を確認する。

## 資料

| 資料 | 内容 |
| --- | --- |
| [実装・検証記録](docs/PROGRESS.md) | P1～P8 の変更点、運用上の選択、実環境での未確認事項 |
| [P8 移行判定](docs/P8.md) | 新旧混在時の問題、受入試験ごとの到達点、試験手順と切り戻し |
| [P0 比較環境](docs/P0.md) | 試験の仕組み、再採取の手順、旧版での観測値と新版の合格条件、依存と資産の一覧 |
| [移行設計](docs/DESIGN.md) | モジュールの責務、接続・切断・復旧、操作権、録画・配信の設計 |
| [実装計画](docs/IMPLEMENTATION_PLAN.md) | P0～P8 の作業順、各段階の完了条件、実環境での判断事項、切り戻し |
| [互換性の判定基準](docs/COMPATIBILITY.md) | 通信の比較方法、16 項目の受入試験、旧版と新版の混在試験 |
| [通信例 49 ケース](docs/compatibility/v1-samples.json) | 現行 JS に模擬入力を与えたときの DataStream と制御 WebSocket の出力 |

クリック転送は接続中・Close 後・再 Call 後の順で、旧版の模擬試験で **1 → 1 → 1 件**、新版の模擬試験で **1 → 0 → 1 件** を確認した。実機側の受信結果は未測定。

## 比較元の記録

[現行仕様](docs/current/README.md) ・ [通信仕様](docs/current/protocol.md) ・ [問題一覧](docs/current/findings.md) ・ [検証記録](docs/current/verification.md)

基準は `hil-erica.github.io` の `8be3513`。旧版の正常動作と既知の不具合を区別し、正常時は互換性を、修正箇所は新しい期待値を検証する。
