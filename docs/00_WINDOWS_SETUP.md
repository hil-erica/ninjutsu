# 00　別の Windows PC で影分身を開発・起動する

[資料一覧](README.md) ｜ [npm が見つからないとき](#npm-path) ｜ [Unity 連携の配置と起動](RECEPTION.md)

Windows 10 / 11 の **Windows 側の PowerShell** で作業する．すでに `npm ci` で止まっている場合は [1．ツールの確認](#tools) から再開する．クローン済みのフォルダーはそのまま使える．

| この PC で行うこと | 必要な手順 |
| --- | --- |
| ソースを編集して画面を確認する | 1〜4．実機，API キー，Unity，WSL は不要 |
| Unity の映像を配信し，人物を選んで操作する | 1〜4 の後，[5．専用ランチャー](#reception)へ．投影版，WSL の再生環境，SkyWay の設定が必要 |
| 既に稼働中の相手をブラウザから操作するだけ | [操作者側の起動方法](01_USER_GUIDE.md#start)へ．配備済みのページを開く PC には Node.js の導入も `private` のコピーも不要 |

<a id="tools"></a>

## 1．Git，Node.js，npm，Chrome を準備する

### インストール済みか確認する

PowerShell を開いて次を実行する．見つからないコマンドがある場合は次の導入手順に進む．

```powershell
git --version
node.exe --version
npm.cmd --version
```

3 つのバージョンが表示され，Node.js が [package.json](../package.json) の条件 **22.13 以上** を満たせば [2．ソースの取得](#clone) へ進む．ブラウザは [Google Chrome](https://www.google.com/intl/ja_jp/chrome/) を用意する．

### 足りないツールをインストールする

[WinGet](https://learn.microsoft.com/ja-jp/windows/package-manager/winget/install) を使える場合は，必要な行だけを実行する．Node.js は LTS 版を選ぶ．[Windows の Node.js インストーラーには npm も含まれる](https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/)．

```powershell
winget install --id Git.Git -e --source winget
winget install --id OpenJS.NodeJS.LTS -e --source winget
```

`winget` が見つからない場合は [Git for Windows](https://git-scm.com/install/windows) と [Node.js 公式ダウンロード](https://nodejs.org/ja/download) からインストールする．Node.js は Windows 用の LTS 版を選び，npm と PATH への追加を有効にして進める．

**インストール後はターミナルをいったん閉じる．** VS Code の統合ターミナルを使う場合は VS Code も開き直す．新しい PowerShell で先ほどの 3 コマンドを再実行する．

<a id="npm-path"></a>

### 「npm は認識されません」と表示されたら

`npm ci` はプロジェクトの依存パッケージを入れるコマンドである．まず npm 自体が使えるようにする．

```powershell
Get-Command node.exe,npm.cmd -ErrorAction SilentlyContinue | Select-Object Name,Source
$nodeDir = Join-Path $env:ProgramFiles 'nodejs'
Test-Path -LiteralPath "$nodeDir\node.exe"
Test-Path -LiteralPath "$nodeDir\npm.cmd"
```

| 結果 | 対処 |
| --- | --- |
| `node.exe` と `npm.cmd` のバージョンが表示される | 標準以外の場所に導入されていても続行できる．`npm.ps1` の実行が禁止されている場合も，以下の手順では `npm.cmd` を使う |
| コマンドが見つからず，`Test-Path` が両方 `True` | 下の手順で現在の PowerShell の PATH に追加する |
| 見つからないコマンドの `Test-Path` が `False` | 標準の導入先にはそのファイルがない．別の導入先がなければ Node.js の LTS 版をインストールまたは修復する |

```powershell
$env:Path = "$nodeDir;$env:Path"
node.exe --version
npm.cmd --version
```

上の変更はこの端末でのみ有効である．後でエクスプローラーから `SkyWay.cmd` を開く場合は，Windows のユーザー環境変数 `Path` に実際の Node.js フォルダーを追加し，新しい端末でも両方が見つかることを確認する．

<a id="clone"></a>

## 2．ソースを取得する

以下では `$HOME\Workspace` を例にする．別の場所にクローン済みなら，その作業フォルダーに読み替える．

**初めて取得する場合だけ**，リポジトリにアクセスできる GitHub アカウントでクローンする．

```powershell
New-Item -ItemType Directory -Force -Path "$HOME\Workspace\github" | Out-Null
Set-Location -LiteralPath "$HOME\Workspace\github"
git clone --branch main https://github.com/hil-erica/ninjutsu.git
```

**クローン済みの場合もここから** 作業場所を確認する．

```powershell
Set-Location -LiteralPath "$HOME\Workspace\github\ninjutsu"
git status --short --branch
Get-Item -LiteralPath package.json,package-lock.json
```

新規クローンでは `main` と 2 ファイルの名前が表示される．`package.json` が見つからない場合は，親フォルダーや配布 ZIP の展開先にいないか確認する．

<a id="build"></a>

## 3．依存パッケージを入れてビルドする

`ninjutsu` 直下で実行する．エラーが出たらその段階で止め，原因を解消してから次へ進む．

```powershell
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
Test-Path -LiteralPath .\dist\kagebunshin.html
```

最後に `True` が表示されればビルド済みである．[npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/) は `package-lock.json` に合わせて `node_modules` を作り直す．旧 PC から `node_modules` や `dist` をコピーする必要はない．

<a id="local"></a>

## 4．外部に接続せず，模擬映像をクリックする

同じ PowerShell で実行し，起動中は端末を開いたままにする．

```powershell
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

1. 自動で開く通常画面では入室せず，Chrome で [ローカル確認の URL](http://127.0.0.1:5173/kagebunshin.html?mode=local&myuserid=operator&myroomid=demo&remoteuserid=robot&teleopemode=true) を開く．`mode=local` が模擬操作の指定である．
2. 「ローカル確認」，相手 `robot`，映像操作オンを確認し，**Ready → Call** と進む．模擬映像を 1 回クリックし，映像下の転送件数が 1 件増えれば成功．
3. **Close → 退出** の順に操作し，PowerShell で **Ctrl+C** を押す．ポート 5173 が使用中なら，先に自分が起動した開発サーバーを終了する．

![模擬映像をクリックして robot への転送が 1 件になった画面](manual/images/local-check.png)

*図1　模擬相手への転送結果．この段階で Unity の映像や 3DViewer の人物は表示されない．*

画面の開発だけならここで準備完了．次回は `ninjutsu` 直下でこの節の起動コマンドから再開できる．[開発時の回帰試験](DEVELOPMENT.md#regression)と [LAN 直接接続版の起動](lan/01_RUNBOOK.md)も参照する．

<a id="reception"></a>

## 5．Unity の映像と人物再生を使う場合

[専用ランチャーの配置と起動](RECEPTION.md#install)に進む．ビルド済みなら `install.ps1` から始める．このスクリプトが `Start.cmd` や `SkyWay.cmd` を配置する．**起動設定のうち手動で移すのは `N2H-reception\private` だけ**である．Unity 投影版と [WSL の再生環境](RECEPTION.md#wsl-deploy) は別途用意する．既に WorldTracker が動く WSL では，新しい PC 上でスクリプトを配備し，その端末の証明書と鍵を作る．
