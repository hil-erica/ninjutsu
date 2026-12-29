# Documentation Rules

Claude Code，CodexなどのAIコーディングエージェントと人間の開発者が共通して使用するドキュメント作成・更新ルール．
言語，フレームワーク，OSに依存せず適用する．既存リポジトリに固有の規約がある場合は，その規約を優先する．

## 1. 基本方針

- トップREADMEはプロジェクトの入口とする．詳細な仕様書やマニュアルにしない．
- 初めてリポジトリを開いた人が，目的，構成，利用開始方法を短時間で把握できるようにする．
- 詳細情報は目的別に分割し，必要な情報へリンクで到達できるようにする．
- ドキュメントは必要になった段階で追加する．空のファイルや不要な章を作らない．
- 同一の情報を複数の場所に重複して記載しない．
- 実装，設定，テスト，ドキュメントの整合性を維持する．

## 2. トップREADME

ルートの `README.md` は原則として以下の5項目に絞る．

| 項目 | 記載内容 |
| --- | --- |
| Overview | プログラムの目的，対象ユーザー，主な機能を簡潔に記載する． |
| Architecture | システム全体の構成やデータフローをMermaid等で示す． |
| Quick Start | 最小構成でインストール，実行，動作確認する手順を示す． |
| Documentation | 詳細ドキュメントの目次や主要なページへのリンクを示す． |
| License | 確定済みのライセンス名とライセンスファイルへのリンクを示す． |

### 2.1 記載ルール

- Overviewは原則として数行とし，主要機能が複数ある場合は短い箇条書きで補足する．
- GUIアプリケーションでは，必要に応じて代表的なスクリーンショットを1枚掲載する．
- Architectureには主要なモジュールとその関係を示し，詳細なクラス図や個別処理は `docs/` に分離する．単純なツールでは無理に図を作らない．
- Quick Startには，想定するOS・ランタイム・ハードウェアなどの最小限の前提条件を明記し，実行可能なコマンドと成功時の確認方法を記載する．
- 複数のインストール方法がある場合，代表的な方法のみをQuick Startに記載し，その他は詳細ドキュメントへ誘導する．
- 実機を操作するプログラムでは，安全な初期動作確認方法，必要な前提条件，停止方法を省略しない．
- ライセンスが未決定・未確認の場合はその旨を記載する．AIがライセンスを推測・決定してはならない．
- 規模が小さく詳細ドキュメントが存在しない場合は，空のDocumentationセクションを作る必要はない．
- バッジはCIの状態やライセンス等，利用判断に必要なものだけにする．

### 2.2 トップREADMEに置かない情報

- 完全な依存関係一覧やOS別の詳細なインストール手順
- 全パラメータ，API，ROS 2 Topic・Service・Actionの仕様
- アルゴリズムや内部実装の詳細
- 詳細なテスト手順，デバッグ手順，トラブルシューティング
- 設計判断の経緯，開発計画，詳細な変更履歴
- ライセンス全文，サードパーティーの著作権表示全文
- 開発者・AIエージェント向けの詳細な作業ルール

ただし，利用開始に不可欠な安全上の注意や制約はトップREADMEにも記載する．

### 2.3 READMEテンプレート

以下は構成例であり，実際のモジュール名，コマンド，リンクに置き換える．存在しない機能やファイルを記載しない．

````markdown
# Project Name

## Overview

プロジェクトの目的と主な機能を簡潔に記載する．

## Architecture

```mermaid
flowchart LR
    A[Input] --> B[Processing]
    B --> C[Output]
```

## Quick Start

前提条件：対象OS，必要なランタイム等

```bash
# 実際に使用可能なセットアップ・実行コマンド
```

動作確認：期待する出力や状態を記載する．

## Documentation

- [ドキュメント一覧](docs/README.md)
- [インストール](docs/01_installation.md)
- [使い方](docs/03_usage.md)

## License

[LICENSE](LICENSE) を参照．
````

## 3. 詳細ドキュメント

詳細情報は原則として `docs/` に配置する．`docs/README.md` を入口兼目次とし，各ページの目的と推奨される読む順序が分かるようにする．
MkDocs等で `index.md` が標準となる場合は，既存の方式に従う．

### 3.1 推奨構成

以下は中規模プロジェクトの構成例であり，必要なファイルのみ作成する．

```text
project/
├── README.md
├── LICENSE
├── CHANGELOG.md
├── CONTRIBUTING.md
├── THIRD_PARTY_NOTICES.md
├── AGENTS.md
├── CLAUDE.md
├── DOCUMENTATION_RULES.md
├── docs/
│   ├── README.md
│   ├── 01_installation.md
│   ├── 02_configuration.md
│   ├── 03_usage.md
│   ├── 04_architecture.md
│   ├── 05_interfaces.md
│   ├── 06_development.md
│   ├── 07_testing.md
│   ├── 08_troubleshooting.md
│   ├── assets/
│   └── adr/
├── src/
├── config/
├── scripts/
├── examples/
└── tests/
```

### 3.2 ファイルの役割

| ファイル | 内容 |
| --- | --- |
| installation | 対応環境，依存関係，環境構築，ビルド手順 |
| configuration | 設定ファイル，設定値，単位，デフォルト値 |
| usage | 利用方法，実行オプション，具体的な使用例 |
| architecture | 詳細なシステム構成，責務分担，データフロー，設計思想 |
| interfaces | API，通信プロトコル，データ形式，ROS 2インタフェース |
| development | 開発環境，内部実装，拡張方法 |
| testing | テストの実行方法，評価方法，成功条件 |
| troubleshooting | 症状，確認方法，原因，解決方法 |

規模の拡大に伴い，下記のような目的別サブディレクトリを作成してもよい．細分化しすぎないこと．

| 分類 | 読者の目的 | 例 |
| --- | --- | --- |
| tutorials/ | 学習する | チュートリアル，初回実行 |
| how-to/ | 特定の作業を達成する | センサー追加，デバッグ |
| reference/ | 情報を逆引きする | パラメータ，API，Topic一覧 |
| explanation/ | 仕組みを理解する | アルゴリズム，設計思想 |

## 4. ファイル命名規則

- 読む順序に意味があるMarkdownファイルにはゼロ埋めした番号を付ける．例：`01_installation.md`．
- 同じ階層では桁数と命名形式を統一する．
- 独立したリファレンスには連番を付けない．例：`api_reference.md`，`ros2_topics.md`．
- 設計判断記録（ADR）には独立した通し番号を使用する．例：`0001_use_cyclonedds.md`．
- 通常のドキュメントファイルは英小文字とアンダースコアを基本とする．既存の規約があればそちらを優先する．
- `README.md`，`LICENSE`，`CHANGELOG.md` 等の慣用名には連番を付けない．
- 既存リンクを壊すような不要なリネームや振り直しを避ける．
- 順序の変更が多い大規模なドキュメントでは，ファイル名ではなく目次やナビゲーション設定で順序を管理する．

## 5. ライセンス・管理系ファイル

プロジェクトの利用方法とは異なる管理情報をREADME本文に詰め込まない．

| ファイル | 用途 |
| --- | --- |
| LICENSE | 自プロジェクトの正式なライセンス |
| THIRD_PARTY_NOTICES.md | 外部ライブラリ，モデル，データ，素材等のライセンス・著作権表示 |
| NOTICE | 適用されるライセンスで必要な通知事項 |
| CHANGELOG.md | バージョンごとの利用者向けの変更履歴 |
| CONTRIBUTING.md | コントリビューション，コミット，PR，コーディング規約 |
| SECURITY.md | 脆弱性の報告方法 |
| CODE_OF_CONDUCT.md | コミュニティの行動規範 |
| CITATION.cff | 研究成果の引用方法 |
| AGENTS.md | Codex等に対する作業指示 |
| CLAUDE.md | Claude Codeに対する作業指示 |

- プロジェクトの規模，公開範囲，管理上の必要性に応じて作成する．
- ライセンス全文は正式なライセンスファイルに置く．必要な著作権表示や通知ファイルを省略しない．
- 自プロジェクトのライセンスとサードパーティーのライセンスを混同しない．
- ライセンスの名称，条件，バージョン，適用範囲は確認できた情報のみ記載する．
- ライセンス不明の依存物，商用利用の制限，配布時に条件が生じる依存物は未確認事項として明示する．
- ライセンスの新規設定，変更，削除は権限を持つ人の指示なしに行わない．

## 6. Markdownと図表

- 見出し階層を適切に使用し，各ページのH1は原則1つとする．
- 内容に合った箇条書き，表，コードブロックを使用する．
- 文章だけでは伝わりにくい手順や要素間の関係などは，画像や図解で補うことを推奨する．
- 処理フローやシステム構成図には原則としてMermaidを使用する．
- 構成図はflowchart，通信・処理順序はsequenceDiagram，状態遷移はstateDiagramを優先する．
- 複雑すぎる図は分割し，主要な関係が読み取れるようにする．
- 実際の外観，物理的な構造，GUIの説明には画像やスクリーンショットを利用する．
- ドキュメントから参照する画像は原則として `docs/assets/` 等に配置する．
- リポジトリ内のリンクは相対リンクとし，ファイルの存在とパスの正しさを確認する．
- 独自のMarkdown拡張は必要がない限り使用しない．
- 日本語では句読点に「．」「，」を使用し，簡潔な常体で記載する．

## 7. AIエージェントの作成・更新ルール

### 作業前

1. 既存のREADME，ドキュメント，開発ルールを確認する．
2. ソースコード，設定ファイル，ビルド・実行スクリプト，テストを確認する．
3. 既存の構成や命名規則を尊重し，無断で全面的に書き直さない．

### 作業中

- 実装済み機能と未実装・予定の機能を明確に区別する．
- 実在しないファイル，クラス，コマンド，オプション，通信仕様を作らない．
- 不明な仕様は推測で断定せず，未確認であることを明記する．
- コマンドは用途と実行ディレクトリが分かる形にする．
- 実行確認したコマンドはその結果と整合させる．未検証の場合は明示する．
- 秘密鍵，トークン，パスワード，実環境の機密情報を記載しない．
- コードや設定を変更した場合，影響するドキュメントも同じ変更に含める．
- 不要になった説明は削除する．同じ内容を追記で重複させない．

### 作業完了時チェックリスト

- [ ] トップREADMEだけで目的，構成，開始方法が分かる．
- [ ] 詳細は適切なドキュメントに分離されている．
- [ ] 目次・相対リンク・画像パスが正しい．
- [ ] Mermaidの構文と図の内容が実装に整合している．
- [ ] コマンド，設定値，ファイルパス，対応環境が正しい．
- [ ] 実装済み・未実装，検証済み・未検証が区別されている．
- [ ] ライセンスや権利に関する記載を独断で変更していない．
- [ ] 不要な重複，冗長な説明，空のページがない．

## 8. Claude Code・Codexでの適用方法

このファイルをリポジトリのルートに配置し，共通ルールの原本とする．
既存の `CLAUDE.md` と `AGENTS.md` に以下を追記する．既存の指示は削除しない．

```markdown
## Documentation

ドキュメントを作成・編集する前に，ルートの
[DOCUMENTATION_RULES.md](DOCUMENTATION_RULES.md) を読み，その規約に従うこと．
```

共通ルールを個別のエージェント用ファイルに全文複製しない．
プロジェクト固有の規約だけをそれぞれの指示ファイルに追記する．

## 参考

- [GitHub Docs — About the repository README file](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes)
- [GitHub Docs — Creating diagrams](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams)
- [GitHub Docs — Licensing a repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)
- [Standard Readme](https://github.com/RichardLitt/standard-readme)
- [Diátaxis](https://diataxis.fr/)
- [MkDocs — Writing Your Docs](https://www.mkdocs.org/user-guide/writing-your-docs/)
