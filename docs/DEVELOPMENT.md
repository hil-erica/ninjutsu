# 開発・試験・配布コマンド

[ドキュメント一覧](README.md) ｜ [模擬操作の起動](../README.md#quick-start) ｜ [実装・検証記録](12_PROGRESS.md)

コマンドは Windows の PowerShell で，`ninjutsu` のリポジトリ直下から実行する．Node.js 22.13 以上と npm を使い，初回と依存関係の更新時に `npm ci` を実行する．定義は [package.json](../package.json) にある．

## 模擬操作を広げる

[Quick Start](../README.md#quick-start) のローカル確認で次の操作を試す．通常の URL は SkyWay を選択するため，模擬試験では `?mode=local` を付ける．

- **複数の相手**　Remote user ID を `A;B` にする．両者と通話し，Say・運転モード・Option の送信先を変えて，宛先ごとの件数を確認する．
- **要求と行動**　「模擬要求」に回答し，映像下の「人」から「挨拶」を選ぶ．映像クリックと行動選択は，操作した相手を `remotepeerid` に設定し，v1 の `direct` で送る．
- **機器と録画**　[機器の確認](02_LOCAL.md#まずカメラとマイクをこの-pc-内で確認する)を行う．録画を停止して WebM を保存し，タブを閉じる前にファイルを確認する．

## 変更を検査する

| コマンド | 対象と確認方法 |
| --- | --- |
| `npm test` | [旧版の比較試験](P0.md)と新版の単体試験．旧版の既知の不具合を再現するケースも含む |
| `npm run build` | 型検査と Web ビルド．`dist/kagebunshin.html` が入口 |
| `npm run test:e2e` | ビルド後にブラウザでローカル試験．2 画面の SkyWay 試験は入室とシグナリングを模擬する |
| `npm run test:lan` | LAN のブラウザ試験．[実際の再生環境の確認](lan/04_VERIFICATION.md)とは別に実行する |
| `npm run lan:verify` | 専用の N2H.reception で LAN と ROS 2 を結合する．[前提と再試験手順](lan/04_VERIFICATION.md#再試験)を先に確認する |
| `npm run test:p8` | [固定した旧 JS と新版 Chrome の結合試験](P8.md)．Room を模擬し，同一 PC で RTCDataChannel と制御 WebSocket を使う |
| `npm run test:p8:media` | 合成機器で録画と配信を検査する．`ffprobe`，`gst-launch-1.0`，VP9・Opus 用プラグインが必要 |

ブラウザ試験は [Playwright 設定](../playwright.config.ts) に従う．Windows の標準パスに Chrome がなければ `npx playwright install chromium` で Chromium を用意する．チャンネルは `PW_CHANNEL` で変更できる．実際の SkyWay への入室や実機での確認は[試験手順](ROBOT_TRIAL.md)を参照する．

## 配布物を作る

配布物は `artifacts/` に生成する．GitHub Pages では [公開用ファイルの検査と更新手順](03_PAGES.md)に従い，ビルド済みの静的ファイルのみを公開する．起動用の鍵，個別の Room 情報，検証ログ，ZIP は公開対象に含めない．

| 目的 | コマンド | 前提・出力 |
| --- | --- | --- |
| 画面付き操作マニュアル | `pwsh -NoProfile -File scripts/manual/build.ps1` | PowerShell 7 で [Markdown 原稿](01_USER_GUIDE.md) の画像を埋め込み，`artifacts/ninjutsu-user-guide.html` を生成する |
| Windows ローカル版 | `npm run local:pack` | .NET Framework コンパイラと PowerShell 7 が必要．[展開と起動](02_LOCAL.md) |
| LAN 直接接続版 | `npm run lan:pack` | [Node.js のライセンス指定と配布手順](lan/01_RUNBOOK.md)に従う |
| P8 の試験用受信器 | `npm run p8:receiver` | 開発 PC のループバックで配信し，制御指令を転送せずに受け取る |
| P8 の受信器を配布 | `npm run p8:pack` | PowerShell 7 で [ローカル受信器](LOCAL_RECEIVER.md) の ZIP と SHA-256 を生成する |

Windows ローカル版と LAN 版の ZIP には `USER_GUIDE.html` が入る．文書の更新時は [共通ルール](../DOCUMENTATION_RULES.md) を参照し，オフライン版の目次と画像も確認する．

### 操作マニュアルの図を更新する

接続の順序と視差の図は [connection.svg](assets/connection.svg) と [parallax.svg](assets/parallax.svg) を原稿とする．オフライン版には [変換スクリプト](../scripts/manual/build.ps1) が `docs/manual/images/` の PNG を埋め込む．原稿を修正したら，同名の PNG も更新する．

リポジトリ直下で次の PowerShell コマンドを実行すると，Chrome で両図を 1.5 倍の解像度で描画し，PNG とオフライン版 HTML を上書きする．

```powershell
@'
import { chromium } from '@playwright/test'
import { pathToFileURL } from 'node:url'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ locale: 'ja-JP', deviceScaleFactor: 1.5 })
  for (const name of ['connection', 'parallax']) {
    await page.goto(pathToFileURL('docs/assets/' + name + '.svg').href)
    await page.locator('svg').screenshot({ path: 'docs/manual/images/' + name + '.png' })
  }
} finally {
  await browser.close()
}
'@ | node --input-type=module -
if ($LASTEXITCODE -eq 0) { pwsh -NoProfile -File scripts/manual/build.ps1 }
```

完成した HTML をネットワークに接続せずに開く．目次から第 3 章と第 6 章へ移動し，図をクリックして拡大できることを確認する．

## Windows ローカル版の ZIP を検査する

展開先を引数に指定する．以下のパスは例である．4173 番と 4174 番を空け，SkyWay の認証情報を設定する前の配布物を使う．

```powershell
node scripts/local/check.mjs "C:\work\ninjutsu-local"
node scripts/local/check-skyway.mjs "C:\work\ninjutsu-local"
```

前者は同梱サーバーと Chrome の動作を検査し，後者は BAT からの起動設定の受け渡しを検査する．
