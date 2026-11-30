# Repository settings / リポジトリの設定

[English](#english) | [日本語](#日本語)

## English

Record of the GitHub repository settings that protect the project, and what was verified. Last verified: **2026-11-30**, through the GitHub API (read-only). Settings are changed in the GitHub UI by the owner; this file must be updated when they change.

### Branch ruleset `Base` (enforcement: active)

Target: the default branch (`main`). Bypass: repository role *Admin*, **for pull requests only** (no direct pushes).

| Rule | Setting |
| --- | --- |
| Restrict deletions | on |
| Block force pushes | on |
| Require a pull request before merging | on; required approvals **0** (single maintainer); stale-review dismissal, code-owner review, last-push approval, and required thread resolution are off; allowed merge methods: **merge, squash** |
| Require status checks to pass | rule **on, but no check is listed** (`required_status_checks: []`), so CI is not enforced; "require branches to be up to date" is off |
| Linear history, signed commits | not required (commits made through the API/CLI are not signed, and merge commits are used) |

### Tag ruleset `TagRule1` (enforcement: active)

Target: `refs/tags/v*`. Rules: restrict deletions, block force pushes (non-fast-forward), restrict updates. Bypass: repository role *Admin*, always.

### Repository and security settings

| Setting | State |
| --- | --- |
| Automatically delete head branches | on |
| Merge methods allowed in the repository | merge commit, squash, rebase (the ruleset limits pull requests to merge and squash) |
| Private vulnerability reporting | enabled (`SECURITY.md` points to it) |
| Secret scanning and push protection | enabled |
| Dependabot security updates | enabled |
| Default workflow permissions of GitHub Actions | **not verified** (the API path was not reachable from the session). Recommended: read-only, and "Allow GitHub Actions to create and approve pull requests" off. The CI workflow already declares `contents: read` |

### Open items

- Add the CI checks to the required status checks (Issue #31). The recommended way is an aggregate job (for example `CI`) that depends on every matrix job, so the rule survives changes to the OS and Node matrix. Do not add `paths:` filters to the CI workflow: a required check that never runs blocks the pull request.
- Do not require the `github-advanced-security` check: it failed once because of a GitHub-side error unrelated to the change.

## 日本語

プロジェクトを守る GitHub のリポジトリ設定と、確認できた内容の記録。最終確認: **2026-11-30**、GitHub の API(読み取り専用)による。設定の変更は、オーナーが GitHub の画面で行う。変更したら、このファイルも更新すること。

### ブランチのルールセット `Base`(Enforcement: active)

対象: デフォルトブランチ(`main`)。回避(bypass): リポジトリのロール *Admin*、**PR についてのみ**(直接 push は不可)。

| ルール | 設定 |
| --- | --- |
| Restrict deletions | オン |
| Block force pushes | オン |
| Require a pull request before merging | オン。必須の承認数は **0**(メンテナーが 1 人のため)。古いレビューの却下、コードオーナーのレビュー、最後の push の承認、会話の解決の必須化はオフ。許可するマージ方法は **merge、squash** |
| Require status checks to pass | ルールは**オンだが、チェックが 1 件も登録されていない**(`required_status_checks: []`)ため、CI は強制されていない。「ブランチを最新にすること」はオフ |
| 直線の履歴、署名つきコミット | 必須にしない(API/CLI で作るコミットは署名されず、マージコミットを使うため) |

### タグのルールセット `TagRule1`(Enforcement: active)

対象: `refs/tags/v*`。ルール: 削除の制限、強制 push の禁止(non-fast-forward)、更新の制限。回避: リポジトリのロール *Admin*、常に。

### リポジトリとセキュリティの設定

| 設定 | 状態 |
| --- | --- |
| マージ後のブランチの自動削除 | オン |
| リポジトリで許可するマージ方法 | マージコミット、squash、rebase(PR については、ルールセットで merge と squash に限定) |
| Private vulnerability reporting | 有効(`SECURITY.md` が案内している) |
| Secret scanning と push protection | 有効 |
| Dependabot security updates | 有効 |
| GitHub Actions の既定のワークフロー権限 | **未確認**(セッションから、その API のパスに接続できなかった)。推奨: 読み取り専用にし、「Allow GitHub Actions to create and approve pull requests」をオフにする。CI のワークフローは、すでに `contents: read` を宣言している |

### 未了の事項

- CI のチェックを、必須のステータスチェックに追加する(Issue #31)。推奨の方法は、すべてのマトリクスのジョブに依存する集約ジョブ(例: `CI`)を作ることで、OS や Node のマトリクスを変えても、ルールが壊れない。CI のワークフローに `paths:` フィルターを付けないこと。実行されない必須のチェックは、PR をマージできなくする。
- `github-advanced-security` のチェックは必須にしない。GitHub 側の内部エラーで、変更とは無関係に、一度失敗した。
