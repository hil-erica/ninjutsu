# N2H.reception を別 PC に移して起動する

[資料一覧](README.md) ｜ [Windows の初回準備](00_WINDOWS_SETUP.md) ｜ [起動スクリプト一式](../scripts/reception/) ｜ [記入前の BAT](../scripts/reception/start-skyway-debug.example.bat)

**起動設定の引き継ぎで手動コピーするのは配備先の `private` だけ**である．公開スクリプトは Git から再配置する．ブラウザに保存した動作ホイールや動作セットは[動作設定の JSON](01_USER_GUIDE.md#profiles)で別途移せる．

```mermaid
flowchart LR
    A["ninjutsu の公開スクリプト"] -->|"install.ps1"| B["新 PC の配備先"]
    C["旧 PC の private"] -->|"手動で移す"| D["配備先の private"]
    B --> E["Check-SkyWay.cmd"]
    D --> E
    E -->|"設定形式 OK"| F["SkyWay.cmd"]
    G["WSL の install.sh と run.sh --check"] -->|"確認 OK"| F
    H["Unity 投影版"] --> F
```

<a id="install"></a>

## 1．公開スクリプトを配置する

初めての PC は [Windows の準備と模擬操作](00_WINDOWS_SETUP.md) を先に済ませる．Git，Chrome，Node.js 22.13 以上，npm を導入し，`npm.cmd ci` と `npm.cmd run build` まで成功していれば，ここでの再ビルドは不要である．

Windows の PowerShell で，次の例の `$HOME\Workspace` は自分の作業フォルダーに読み替える．

```powershell
Set-Location -LiteralPath "$HOME\Workspace\github\ninjutsu"
if (!(Test-Path -LiteralPath .\dist\kagebunshin.html)) { throw 'Run npm.cmd run build first' }
.\scripts\reception\install.ps1
```

[配置スクリプト](../scripts/reception/install.ps1)が `$HOME\Workspace\N2H-reception` に `Start.cmd`，`SkyWay.cmd`，`Stop.cmd` などを作る．旧 PC からこれらをコピーする必要はない．配置済みなら [更新手順](#update) に進む．**公開用の BAT は編集しない**．

配置先を変更する場合は，リポジトリと Web 公開ディレクトリの外を `-Destination` に指定する．`配備先\..\github\ninjutsu` にソースがない場合は，`ninjutsu` のルートで `$env:NINJUTSU_ROOT = (Get-Location).Path` を設定し，その PowerShell から起動する．

## 2．非公開の BAT を用意する

- **移行**　旧 PC の `N2H-reception\private` を，自分が管理する安全な経路で新 PC の `N2H-reception` 直下へコピーする．配置後のファイルは `$HOME\Workspace\N2H-reception\private\start-skyway-debug.bat`．`ninjutsu\private` や `private\private` に置くと読み込まれない．移行先に別の設定がある場合は上書き前に確認する．
- **新規**　配備先にある `start-skyway-debug.example.bat` を `private\start-skyway-debug.bat` へコピーし，コピーした方の `N2H_USER`（WSL の一般ユーザー），`APPID`，`APIKEY` に値を入力する．二重引用符を残し，値中の `%` は `%%` と書く．
- 非公開 BAT は平文である．Git，Pages，配布 ZIP に入れない．`private/.gitignore` は通常の Git 追加を除外する．設定済みの BAT は信頼できる自分のものだけを使う．ログ，`Room.txt`，Chrome プロファイル，検証画像は引き継ぎに不要である．

```text
N2H-reception/
├── Check-SkyWay.cmd
├── SkyWay.cmd / SkyWay-Robot.cmd / SkyWay-Setup.cmd
├── Start.cmd / Stop.cmd
├── start-skyway-debug.example.bat
├── private/
│   ├── .gitignore
│   └── start-skyway-debug.bat
└── ProjectionBuild/Release/   （Unity 投影版一式を別途用意）
```

## 3．接続せずに確認する

新 PC の PowerShell で実行する．

```powershell
Set-Location -LiteralPath "$HOME\Workspace\N2H-reception"
Test-Path -LiteralPath .\private\start-skyway-debug.bat
.\Check-SkyWay.cmd --quiet
```

`True` と `Private launcher settings OK` が表示されればファイルの場所と設定形式を確認できた．[読込処理](../scripts/reception/settings.cjs)は BAT をテキストとして読み，値は表示しない．SkyWay の認証，Unity の実行，WSL の起動は行わない．失敗した場合はファイルの位置，空欄，同じ項目の重複，`%` の書き方を確認する．`npm` や `node.exe` が認識されない場合は [PATH の確認](00_WINDOWS_SETUP.md#npm-path) に戻る．

<a id="requirements"></a>

## 4．Unity 投影版と WSL の再生環境を確認する

`install.ps1` の対象は Windows の起動スクリプトである．次の 2 つは別途準備する．

1. **Unity 投影版**　旧 PC で使用した `ProjectionBuild\Release` 一式を同じ構成で移すか，[投影版の作成手順（V2-16）](https://github.com/hil-erica/TeleExistence_ROS2/blob/main/docs/protocol/v2/GAZE.md) に従い用意する．`-tele-view` 対応のプレイヤー，DLL，`MiracleHuman_Data`，`resources`，`robot_settings` が必要である．
2. **WSL 2**　Ubuntu 22.04 と ROS 2 Humble を使う．既に WorldTracker が動く環境があれば，下の手順で必要な部分だけ更新する．旧 PC の WSL を丸ごと移す必要はない．

<a id="wsl-deploy"></a>

### 既存の WSL に再生環境を追加する

[WSL のビルド手順](https://github.com/hil-erica/TeleExistence_ROS2/blob/main/docs/RECEPTION.md#build)に従い，`~/ros2_ws/src` の WorldTracker（`kurima-dev`）と TeleExistence_ROS2（`main`）を更新し，両方をビルドする．続けて **WSL の Bash** で実行する．

```bash
cd ~/ros2_ws/src/TeleExistence_ROS2
bash scripts/reception/install.sh
bash ~/.config/teleexistence/n2h-reception/run.sh --check
```

`Reception checks OK` が出れば，受信設定とこの端末の証明書を確認できた．秘密鍵，個人の YAML，Room はコピーしない．WSL の一般ユーザー名が変わったら，移行した非公開 BAT の `N2H_USER` を合わせる．WSL の環境自体を引き継ぐ場合だけ[補足](#wsl)を参照する．

### Windows から配置を確認する

配備先の PowerShell で次を確認する．`N2H_USER` と同じ WSL の一般ユーザー名を入力する．

```powershell
Test-Path -LiteralPath .\ProjectionBuild\Release\MiracleHuman.exe
wsl.exe --list --verbose
$env:N2H_DISTRO = 'WorldTracker-22.04'
$env:N2H_USER = Read-Host 'WSL user'
wsl.exe --distribution $env:N2H_DISTRO --user $env:N2H_USER --exec test -r "/home/$env:N2H_USER/.config/teleexistence/n2h-reception/run.sh"
$LASTEXITCODE
```

EXE の確認が `True`，WSL の登録名が一覧にあり，最後の結果が `0` なら起動に進む．WSL 名が異なる場合は `N2H_DISTRO` を登録名に合わせる．この端末で設定した `N2H_USER` は非公開 BAT の値より優先される．

<a id="launch"></a>

## 5．起動して映像を確認し，停止する

実機の通信経路を分離し，他の MiracleHuman と同じ機体のセッションを終了する．[Room 共有](protocol/v2/GAZE.md)では同じ Room で通話した全員が操作できる．下表から目的に合う起動方法を 1 つ選ぶ．

| 目的 | 配備先で起動するもの |
| --- | --- |
| 同じ PC で両画面を開く | `SkyWay.cmd`．Unity の映像と [3DViewer](01_USER_GUIDE.md#viewer) を確認する |
| 操作者が別 PC にいる | `SkyWay-Robot.cmd`．毎回生成する `Room.txt` の ID を今回の操作者にだけ伝える．操作者に `private` を渡す必要はない |
| ブラウザで認証情報を入力する | `SkyWay-Setup.cmd`．非公開 BAT がない場合は先に `N2H_USER` を設定する |
| SkyWay を使わずに模擬通話する | `Start.cmd`．WSL と Unity は使う．LAN 直接接続や Unity 映像の配信は行わない |
| 終了する | 追従，動作，配信を停止し，通話を終了して `Stop.cmd` |

### 同じ PC で SkyWay を使う例

配備先で `.\SkyWay.cmd` を実行する．`Start.cmd` では Unity 映像を配信しない．

1. Unity に **(LocalDebugMode)** と対象環境が表示されることを確認する．表示がなければ操作を中止し，`.\Stop.cmd` で終了する．
2. ロボット側の Chrome タブを開いたままにし，操作者側で Unity 映像が更新されることを確認する．「操作設定」で機体と接続状態を確認し，[3DViewer](01_USER_GUIDE.md#viewer) で人物を選択してから「選択解除」で追従が止まることを確認する．
3. [終了手順](01_USER_GUIDE.md#stop)に従って追従，動作，配信を停止し，切断・退出する．配備先で `.\Stop.cmd` を実行し，専用のセッションと Unity が閉じることを確認する．

起動に失敗したら `session.log`，`error.log`，`ros.log`，`player.log` を配備先で確認する．ログをそのまま Git に追加しない．

### Windows 版の 2 画面デバッグも使う場合

自動接続では [session.cjs](../scripts/reception/session.cjs) が `APPID` と `APIKEY` を使い，Room は起動時に生成する．非公開 BAT の `MYROOMID` 以降は [Windows 版の 2 画面デバッグ](02_LOCAL.md)用である．この単体試験も使う場合に限り，`npm.cmd run local:pack` で作成した配布版を `local\ninjutsu-local.exe` がある配置で展開し，`private\start-skyway-debug.bat` から起動する．終了は `local\stop-skyway-debug.bat` を使う．

<a id="update"></a>

## 6．次回以降の更新

専用セッションを停止し，`main` を使う場合は `git status --short --branch` で作業中の変更を確認する．更新してよい状態で次を実行する．`-Update` は公開スクリプトを再配置し，既存の非公開 BAT を保持する．

```powershell
Set-Location -LiteralPath "$HOME\Workspace\github\ninjutsu"
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw 'git pull failed' }
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
.\scripts\reception\install.ps1 -Update
```

WSL 側も更新する場合は [再ビルドと配備の更新](https://github.com/hil-erica/TeleExistence_ROS2/blob/main/docs/RECEPTION.md#update) に従う．`bash scripts/reception/install.sh --update` は WSL の既存 YAML と鍵を保持する．

<a id="wsl"></a>

## 補足　旧 PC の WSL を移す場合

既に動作している専用環境を引き継ぐ例である．[Microsoft の WSL コマンド一覧](https://learn.microsoft.com/ja-jp/windows/wsl/basic-commands)も参照する．WSL 全体のバックアップには鍵や個人設定も含まれ得る．自分が管理する保存先と転送手段を使い，リポジトリや配布物には含めない．

**旧 PC** で `Stop.cmd` を実行し，ROS 2 などの作業も終了してから，PowerShell で `wsl.exe --list --verbose` を確認する．対象が `Stopped` になってから未使用のファイル名に保存する．

```powershell
New-Item -ItemType Directory -Force -Path 'D:\Backup' | Out-Null
if (Test-Path -LiteralPath 'D:\Backup\WorldTracker-22.04.tar') { throw 'Choose a new backup file' }
wsl.exe --export WorldTracker-22.04 D:\Backup\WorldTracker-22.04.tar
```

**新 PC** に WSL が未導入なら管理者の PowerShell で `wsl.exe --install --no-distribution` を実行し，必要に応じて Windows を再起動する．転送した tar を下記の場所に置き，普段使う Windows アカウントで `wsl.exe --list --verbose` を確認する．同名の環境がある場合は登録を解除せず，既存環境を確認する．新規登録時のみ空の保存先を指定する．

```powershell
New-Item -ItemType Directory -Force -Path 'D:\WSL' | Out-Null
wsl.exe --import WorldTracker-22.04 D:\WSL\WorldTracker-22.04 D:\Backup\WorldTracker-22.04.tar --version 2
wsl.exe --list --verbose
```

登録名とバージョン `2` を確認する．取り込んだ環境には旧 PC の鍵も含まれるため，[更新と復旧](https://github.com/hil-erica/TeleExistence_ROS2/blob/main/docs/RECEPTION.md#update)に従い，旧証明書と鍵を安全に退避して新 PC のペアを作成する．[第 4 節の確認](#requirements)に戻る．
