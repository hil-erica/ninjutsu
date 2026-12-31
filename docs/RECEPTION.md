# N2H.reception の起動設定を別 PC へ移す

[資料一覧](README.md) ｜ [起動スクリプト一式](../scripts/reception/) ｜ [記入前の BAT](../scripts/reception/start-skyway-debug.example.bat)

**起動設定の引き継ぎで手動コピーするのは配備先の `private` だけ**である．公開スクリプトは Git から再配置する．ブラウザに保存した動作ホイールや動作セットは[動作設定の JSON](01_USER_GUIDE.md#profiles)で別途移せる．

```mermaid
flowchart LR
    A["ninjutsu の公開スクリプト"] -->|"install.ps1"| B["新 PC の配備先"]
    C["旧 PC の private"] -->|"手動で移す"| D["配備先の private"]
    B --> E["Check-SkyWay.cmd"]
    D --> E
    E -->|"設定形式 OK"| F["SkyWay.cmd"]
    G["Unity 投影版と WSL 再生環境"] --> F
```

## 1．公開スクリプトを配置する

前提は Windows，Chrome，Node.js 22.13 以上と npm．PowerShell で `ninjutsu` のルートから実行する．下記の例では作業フォルダーの下に `github\ninjutsu` と `N2H-reception` が並ぶ．**公開用の BAT は編集しない**．

```powershell
npm ci
npm run build
.\scripts\reception\install.ps1
```

[配置スクリプト](../scripts/reception/install.ps1)は対象をファイル名で限定してコピーする．既に配置済みなら [停止](01_USER_GUIDE.md#stop)してから `.\scripts\reception\install.ps1 -Update` を実行する．既存の非公開 BAT は更新しない．別の配置にする場合はリポジトリと Web 公開ディレクトリの外を `-Destination` に指定し，起動端末の `NINJUTSU_ROOT` 環境変数に `ninjutsu` の絶対パスを指定する．

## 2．非公開の BAT を用意する

- **移行**　旧 PC の `N2H-reception\private` を，自分が管理する安全な経路で新 PC の `N2H-reception` 直下へコピーする．`private\private` と二重にしない．移行先に別の設定がある場合は上書き前に確認する．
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

配備先で `Check-SkyWay.cmd` を実行する．`Private launcher settings OK` が表示されれば設定の形式を確認できた．[読込処理](../scripts/reception/settings.cjs)は BAT をテキストとして読み，値は表示しない．SkyWay の認証，Unity の実行，WSL の起動は行わない．失敗した場合はファイルの位置，空欄，同じ項目の重複，`%` の書き方を確認する．

## 4．Unity と ROS 2 をつなぐ

- [Unity 投影版の手順](https://github.com/hil-erica/TeleExistence_ROS2/blob/main/docs/protocol/v2/GAZE.md)に従い，`ProjectionBuild\Release` に機体設定を含む一式を置く．専用プレイヤーは `-tele-view` を使う．
- WSL の既定は `WorldTracker-22.04`．専用の `~/.config/teleexistence/n2h-reception/run.sh` と再生環境が必要で，Windows の配置スクリプトには含まれない．WSL 名やユーザーが異なる場合は `N2H_DISTRO` と `N2H_USER` を起動端末で設定する．ユーザー名は環境変数を優先する．
- 実機の通信経路を分離し，Unity が **(LocalDebugMode)** であることを確認する．[Room 共有](protocol/v2/GAZE.md)では同じ Room で通話した全員が操作できる．

| 目的 | 配備先で起動するもの |
| --- | --- |
| 同じ PC で両画面を開く | `SkyWay.cmd`．Unity の映像と [3DViewer](01_USER_GUIDE.md#viewer) を確認する |
| 操作者が別 PC にいる | `SkyWay-Robot.cmd`．毎回生成する `Room.txt` の ID を今回の操作者にだけ伝える．操作者に `private` を渡す必要はない |
| ブラウザで認証情報を入力する | `SkyWay-Setup.cmd`．非公開 BAT がない場合は先に `N2H_USER` を設定する |
| SkyWay を使わずに模擬通話する | `Start.cmd`．WSL と Unity は使う．LAN 直接接続や Unity 映像の配信は行わない |
| 終了する | 追従，動作，配信を停止し，通話を終了して `Stop.cmd` |

自動接続では [session.cjs](../scripts/reception/session.cjs) が `APPID` と `APIKEY` を使い，Room は起動時に生成する．非公開 BAT の `MYROOMID` 以降は [Windows 版の 2 画面デバッグ](02_LOCAL.md)用である．この単体試験も使う場合に限り，`npm run local:pack` で作成した配布版を `local\ninjutsu-local.exe` がある配置で展開し，`private\start-skyway-debug.bat` から起動する．終了は `local\stop-skyway-debug.bat` を使う．
