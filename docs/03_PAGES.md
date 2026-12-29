# ninjutsu の GitHub Pages 設定

[操作者向けの起動URLと入室手順](01_USER_GUIDE.md#start) ｜ [通話から3DViewerまで](01_USER_GUIDE.md#connect)

**公開前の確認**　`main` を更新しても公開用の `gh-pages` は自動更新されない．`git log -1 --format=%s origin/gh-pages` の `Publish ninjutsu` に続くコミットを確認する．v2と3DViewerを使うには対応ビルドと操作者用の起動設定が必要．公開URL，HTML，BATには実際の認証情報を含めない．Room共有では入室して通話した参加者が操作できる．

[ロボット側 PC の手順](ROBOT_TRIAL.md) ｜ [P8 検証記録](P8.md)

## 最初の公開時

1. リポジトリの管理者が [hil-erica/ninjutsu の Settings → Pages](https://github.com/hil-erica/ninjutsu/settings/pages) を開く．
2. Build and deployment で Source を **Deploy from a branch** にする．Branch に **`gh-pages`**，フォルダーに **`/ (root)`** を選択し Save を押す．ソースや比較用のファイルを含む `main` は選択しない．
3. デプロイ完了後，[入口](https://hil-erica.github.io/ninjutsu/) が [Setup](https://hil-erica.github.io/ninjutsu/kagebunshin.html) に移動し，Settings から [ロボット用 BAT](https://hil-erica.github.io/ninjutsu/utils/kagebunshin2launcher_robot.bat) を保存できることを確認する．

非公開リポジトリでの Pages 利用可否は契約による．個人アカウントの場合は GitHub Pro 等が必要．リポジトリが非公開でも Pages の内容は一般に公開される．選択できない場合は管理者がプランと権限を確認する．リポジトリ自体の公開範囲は変更しない．[GitHub の公開元の設定](https://docs.github.com/ja/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 更新する開発 PC

```mermaid
flowchart TB
    A["開発 PC の main"] -->|"git push origin main"| S["main（GitHub）"]
    A -->|"npm run pages:stage"| B["gh-pages（手元）"]
    B -->|"git push origin gh-pages"| P["gh-pages（公開）"]
    P -->|"公開元は /（root）"| U["GitHub Pages"]
```

*図1　ソースの更新とサイトの公開．`pages:stage` が扱うのは開発 PC 内のビルド結果とブランチである．*

`gh-pages` に含めるのは検査済みの静的ファイルと `.nojekyll` だけである．既存の `hil-erica.github.io` リポジトリや `Ninjutsu2` ディレクトリは変更しない．以下のコマンドは開発 PC の `ninjutsu` リポジトリ直下で実行する．

1. `main` で `git fetch origin`，`npm ci`，`npm test`，`npm run test:e2e`，`npm run pages:check` の順に実行する．公開 BAT は初期値のままにする．個人用のファイルは `public/` に入れない．
2. ソース変更をコミットし，`git push origin main` で送る．作業ツリーがクリーンな状態で `npm run pages:stage` を実行する．[作成スクリプト](../scripts/pages.mjs) はビルド結果を検査し，作業ツリーを切り替えずにローカルの `gh-pages` にコミットを作る．通信や push は行わない．
3. `git ls-tree -r --name-only gh-pages` と `git log -1 gh-pages` で対象を照合し，`git push origin gh-pages` を実行する．履歴が異なる場合は差分を調査し，強制上書きしない．
4. 公開後に上記 2 つの URL と BAT を確認する．実機で試す前に [受信だけの試験](ROBOT_TRIAL.md) を行う．

切り戻し時は制御中継と配信を止め，双方の接続解除を確認する．直前に検証済みのソースを `main` に復元して同じ手順で再配布する．端末側で旧版へ戻す場合は [P8 の既知の制約](P8.md) を再確認する．
