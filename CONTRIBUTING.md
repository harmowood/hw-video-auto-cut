# Contributing

[English](#english) | [日本語](#日本語)

## English

The project is currently pre-development. Work items are collected in [Issues](https://github.com/harmowood/hw-video-auto-cut/issues).

1. Comment on the Issue you want to work on to avoid duplicated effort.
2. Create a branch and open a pull request summarizing your change, linked to the corresponding Issue.
3. Do not commit real videos or confidential information. Use short test media that can be generated.
4. When bringing in third-party code, record its origin and license in `THIRD_PARTY_NOTICES.md`.
5. Write Markdown files in both English and Japanese in the same file (English first, then Japanese).

Setup, commands, and test details are in [docs/development.md](docs/development.md).

### Merging

`main` is protected by a repository ruleset (details and the last verification: [docs/repository-settings.md](docs/repository-settings.md)):

- Changes go through a pull request (no required approvals, because there is a single maintainer); direct pushes, force pushes, and deleting `main` are blocked.
- Allowed merge methods: merge commit and squash.
- Required status checks: the rule is enabled but **no check is registered yet**, so CI is not enforced. The check to register is `CI` (Linux and Windows on Node 24 and 26); macOS is informational and not required, because GitHub's macOS runners are often unavailable. Wait for the CI jobs to pass before merging anyway (Issue #31). (The macOS job is temporarily switched off.)
- Head branches are deleted automatically after merging.
- Tags matching `v*` cannot be deleted or moved (needed for releases).
- Repository admins can bypass the rules for pull requests only, for emergencies.

For rules aimed at AI agents, see [AGENTS.md](AGENTS.md).

## 日本語

現在は開発前の段階で、作業項目は [Issues](https://github.com/harmowood/hw-video-auto-cut/issues) にまとめています。

1. 取り組む Issue にコメントして重複を避けてください。
2. ブランチを切り、変更をまとめた PR を作成し、対応する Issue を紐づけてください。
3. 実動画や機密情報はコミットしないでください。テスト素材は生成可能な短尺のものを使います。
4. 第三者コードを取り込む場合は `THIRD_PARTY_NOTICES.md` に由来とライセンスを記録してください。
5. Markdown ファイルは、英語と日本語を同一ファイルに記載してください(英語を先、日本語を後)。

セットアップ、コマンド、テストの詳細は [docs/development.md](docs/development.md) にあります。

### マージについて

`main` は、リポジトリのルールセットで保護されています(設定内容と最終確認は [docs/repository-settings.md](docs/repository-settings.md)):

- 変更は PR 経由で行います(メンテナーが 1 人のため、必須の承認数は 0)。直接 push、強制 push、`main` の削除はできません。
- 許可するマージ方法は、マージコミットと squash です。
- 必須のステータスチェック: ルールは有効ですが、**チェックがまだ登録されていない**ため、CI は強制されていません。登録するチェックは `CI`(Linux と Windows の Node 24・26)です。macOS は、GitHub の macOS ランナーが確保できないことが多いため、参考情報で、必須にはしません。それでも、CI の全ジョブが通ってからマージしてください(Issue #31)。 (macOS のジョブは、一時的に止めています。)
- マージ後、ブランチは自動で削除されます。
- `v*` に一致するタグは、削除も移動もできません(リリースのため)。
- リポジトリの管理者は、緊急時に限り、PR についてだけルールを回避できます。

AI エージェント向けのルールは [AGENTS.md](AGENTS.md) を参照してください。
