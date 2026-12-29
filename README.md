# ninjutsu — 影分身の移行

**[影分身 統合操作マニュアル（画面付き）](docs/USER_GUIDE.md)**　[SkyWay・LANの起動](docs/USER_GUIDE.md#start) ｜ [操作接続](docs/USER_GUIDE.md#connect) ｜ [3DViewer・視線](docs/USER_GUIDE.md#viewer) ｜ [動作登録](docs/USER_GUIDE.md#catalog) ｜ [困ったとき](docs/USER_GUIDE.md#help)

Windowsローカル版とLAN版のZIPには `USER_GUIDE.html` を同梱する。単体のオフライン版はPowerShell 7で `pwsh -NoProfile -File scripts/manual/build.ps1` を実行すると `artifacts/ninjutsu-user-guide.html` に生成できる。

[現行の影分身（Ninjutsu2）](https://github.com/hil-erica/hil-erica.github.io/tree/8be35133c8da162b84dd8341180b3b80a2ed9683/Ninjutsu2) の機能とロボット側の通信仕様を維持し、SkyWay を使った遠隔操作サイトを段階的に整理する。

**開発中の検証版です。** 通常 URL と旧 BAT の初期選択は SkyWay。ローカル確認には `?mode=local` または `start-local.bat` を使用する。旧サイトの作業ディレクトリ、実ルーム、ロボットを使わずに起動できる。実環境への切替は未実施。

## 最初はローカルサーバーで試す

**機器の確認**　[Windows ローカル版](docs/LOCAL.md) の `start-device-preview.bat` でこの PC のカメラとマイクを確認できる。初期設定で「機器一覧を取得」を押すと、Ready の前にカメラ映像を横一列にプレビューできる。映像のドラッグまたは「左へ／右へ」で順序を変更し、使うカメラを選択する。マイクテスト後に「選択したカメラとマイクを使う」を ON にして Ready を押す。終了時は退出後に `stop-device-preview.bat` で 4175 番のサーバーを停止する。

言語は初期設定（Setup）と設定（Settings）で日本語と English を切り替えられる。接続後は各映像にマウスを重ねるか Tab で歯車を選び、表示順を変更する。タッチ端末は歯車を常時表示する。マイク・再生機器は「音声」、制御 WebSocket は「通信モニター」から操作する。ドラッグでの並べ替えは初期設定のカメラ欄のみ。

通話中は上部にアイコンと Say を配置する。SkyWay 接続では、Say や運転モードの既定の宛先はメインに表示した相手全員。音声のみの相手は SoundOnly 画像で扱う。相手がサブにしかいない場合は、歯車でメインへ移動してから送信する。地図アイコンで手元の平面図を表示できる。[上部のアイコンと Say](docs/LOCAL.md#上部のアイコンと-say) と [地図の操作](docs/LOCAL.md#ローカルの平面図) を参照。

**1 台の PC で実際に SkyWay に接続する**　[Windows ローカル版](docs/LOCAL.md) を展開し、`start-skyway-debug.bat` の `APPID` と `APIKEY` を手元で設定して実行する。操作者とロボットの両画面で Ready を押す。初回の Call は自動。テスト映像と音声、またはカメラとマイクを使い、映像・音声・v1 制御を確認できる。制御 WebSocket は初期状態で未接続。両側を退出後、`stop-skyway-debug.bat` で 4174 番のサーバーを停止する。

**実験時の通信経路**　SkyWay の初期値は P2P・TURN 許可。直接接続に限定するには両側で P2P を選び、Settings の「TURN中継を許可」を OFF にして接続する。通信モニターに相手ごとの経路・送受信量・速度・RTT・損失率・映像別 FPS を表示する。カメラは制御とマイクを使う場合に最大 6 台。[送信枠と計測値の見方](docs/LOCAL.md#送信枠と通信モニターの読み方) を参照。

SkyWay を使わずに操作本文だけを 2 画面で試す場合は、`start-debug.bat` を実行する。

1 画面の模擬操作は `start-local.bat`、旧操作者と接続するロボット側は `start-robot-local.bat` で起動する。4173 番を使うこれらのモードは、通話を退出後に `stop-local.bat` で停止する。全モードでロボット側 PC への Node.js の導入も GitHub Pages への公開も不要。

開発 PC からは `npm run local:pack` で `artifacts/ninjutsu-local-日時.zip` を作成する。Windows の .NET Framework コンパイラと PowerShell 7 を使用。静的ファイルは EXE 内に格納され、127.0.0.1 のみで配信する。ZIP の展開先を引数に `node scripts/local/check.mjs 展開先` を実行すると同梱のサーバーで Chrome 試験ができる。試験時は 4173 番を空けておく。

未設定の展開先に対し `node scripts/local/check-skyway.mjs 展開先` で、4174 番のサーバーを使った BAT 設定の受け渡しを検証できる。`npm run test:e2e` に含まれる 2 画面の WebRTC 試験は入室とシグナリングを模擬する。実 SkyWay への認証・入室と物理機器は別途確認する。

## SkyWay を使わず LAN 内で通話する

LAN 直接接続は新版同士で使用する。映像・音声と v2 操作は WebRTC P2P、接続管理は同梱の HTTPS/WSS サーバーが担当する。配備先の証明書を準備し、[LAN の起動手順](docs/lan/RUNBOOK.md) に従ってロボット側を起動する。操作者は表示された HTTPS URL を開き、LAN 直接接続 → Ready → 連絡先の Call → 操作設定の「接続」と進む。

開発 PC での実接続試験は `npm run test:lan`。専用のローカルデバッグ環境では [N2H.reception の検証](docs/lan/VERIFICATION.md) を `npm run lan:verify` で実行できる。

## 将来 GitHub Pages を使う場合

**Node.js は不要。** [GitHub Pages の初期設定](docs/PAGES.md) 後に [ロボット用 BAT](https://hil-erica.github.io/ninjutsu/utils/kagebunshin2launcher_robot.bat) をロボット側 PC に保存して実行する。[Setup](https://hil-erica.github.io/ninjutsu/kagebunshin.html) が Chrome で開き、SkyWay 接続が選択される。試験用 Room と認証情報を入力し、「機器一覧を取得」で送信機器を選んでから Ready を押す。最初は制御 WebSocket を閉じたまま画面の受信件数を確認できる。接続先を確認してから Connect を押す。

[実機検証の手順と BAT の設定](docs/ROBOT_TRIAL.md) ｜ [BAT の配布原本](public/utils/kagebunshin2launcher_robot.bat)

## 開発 PC で起動する

Node.js 22.13 以上と npm を使い、リポジトリ直下から実行する。

```powershell
npm ci
npm run dev
```

[ローカル確認を開く](http://localhost:5173/kagebunshin.html?mode=local)。User ID に `operator`、Room ID に `demo`、Remote user ID に `A;B` を指定し、映像操作を ON にして Ready を押す。Call で接続し、模擬映像をクリックして転送件数を確認する。2 台に接続した場合、Say・運転モード・Option の送信先は個別または全員宛てを明示して選ぶ。

「模擬要求」で選択中の模擬端末から入力要求を受け取れる。回答後、映像下の「人」を開き「挨拶」で行動選択を試す。映像クリックと行動選択は本文の `remotepeerid` を維持し、対象の相手へ v1 の `direct` で送る。送信先選択とは独立している。

機器を使う場合は「機器一覧を取得」（get devices）で列挙し、「選択したカメラとマイクを使う」を ON にする。機器名が表示されない場合は許可を求めるボタンを使う。実際のマイクやカメラを有効にした場合、ローカル確認でも録画できる。録画停止後に各 WebM を保存し、タブを閉じる前に保存を確認する。自分のカメラは「機器」で確認する。通話中の「設定」は退出せずに適用できる。「機器」から接続設定を変更して再接続すると通話と配信が終了する。「戻る」で現在の接続を維持できる。

通常 URL では隔離した試験用 Room を使う。「機器一覧を取得」後は選択した機器を Ready で公開する。データのみの試験では、カメラを全て外し「音声を送らない」を選ぶ。マイク OFF のみでは公開枠は残る。[旧版との対応と強制退出](docs/UI_PARITY.md) を参照。制御 WebSocket の自動接続先を事前に確認する。URL で受け取った認証情報をアドレス欄から取り除いても、最初のリクエストや起動元の記録は消えない。実際の鍵をサンプル、ログ、ソースに記録しない。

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
| [LAN 直接接続の仕様書](docs/lan/SPEC.md) ・ [実装計画](docs/lan/IMPLEMENTATION_PLAN.md) | [配布・起動](docs/lan/RUNBOOK.md) ・ [検証記録](docs/lan/VERIFICATION.md) ・ 同一 PC の N2H.reception を確認。別 PC 間の閉域試験は未実施 |
| [通信プロトコル v2 仕様案](docs/protocol/v2/SPEC.md) ・ [実装計画](docs/protocol/v2/IMPLEMENTATION_PLAN.md) | TeleExistence_ROS2 と共有する操作権、動作結果、映像の識別、v1 からの移行手順。[v2 の起動と模擬試験](docs/protocol/v2/RUNBOOK.md) |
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
