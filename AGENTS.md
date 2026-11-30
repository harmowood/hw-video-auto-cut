# AGENTS.md

[English](#english) | [日本語](#日本語)

## English

Shared rules for AI agents (Codex / Cowork / Claude Code, etc.). This file is the single source of truth; `CLAUDE.md` and other agent-specific files refer to it.

### Project status

Pre-development (planning stage). Little or no code exists yet. See GitHub Issues for work items.

### Principles

- Language: TypeScript. An npm-distributed CLI (CLI name `hwvac`, package name `hw-video-auto-cut`).
- Auto-Editor (written in Nim) is a reference source. Do not assume a clone can be used as the npm package as-is. When porting, record the source URL, base commit, ported scope, and changes in `THIRD_PARTY_NOTICES.md`.
- FFmpeg / ffprobe are not bundled; they are external dependencies. Pass arguments to child processes as arrays; never build shell command strings.
- Process videos locally only. Never send them to external services. The tool works entirely on the user's machine apart from the external tools it needs (FFmpeg / ffprobe); **do not add features that require an AI model** (machine learning or generative AI, local or remote). Decision of 2026-11-30 (Issues #18 and #53 were closed as not planned).
- All Markdown files in this repository contain both English and Japanese in the same file (English first, then Japanese). When you change one language, update the other in the same change.

### Prohibited

- Do not commit real videos, confidential information, API keys, or credentials.
- Do not write code that modifies or deletes the source video.
- Do not describe unimplemented or unverified things as implemented (in the README or any other document).

### Development rules

- Commit `package-lock.json` and make installs reproducible with `npm ci`.
- Use short, rights-free test media that can be generated with FFmpeg or similar.
- Keep unit tests (no network, no external tools) separate from integration tests (external tools required).
- Do not depend on OS-specific paths. Verify Windows/macOS-specific behavior in CI on each OS.
- Link work to an Issue and submit it as a pull request.

## 日本語

AI エージェント(Codex / Cowork / Claude Code 等)共通のルールです。ここを正とし、`CLAUDE.md` などから参照します。

### プロジェクト状態

開発前(企画段階)。コードはほぼ未実装。作業項目は GitHub Issues を参照すること。

### 方針

- 言語は TypeScript。npm 配布の CLI(CLI 名 `hwvac`、パッケージ名 `hw-video-auto-cut`)。
- Auto-Editor(Nim 製)は参照元。クローンをそのまま npm パッケージにできると仮定しない。移植するときは参照元 URL・基準コミット・移植範囲・変更点を `THIRD_PARTY_NOTICES.md` に記録する。
- FFmpeg / ffprobe は同梱せず外部依存。子プロセスへの引数は配列で渡し、シェル文字列連結をしない。
- 動画はローカル処理のみ。外部送信しない。必要な外部ツール(FFmpeg / ffprobe)を除き、利用者のマシンだけで完結させる。**AI のモデル(機械学習・生成 AI。ローカルでも外部でも)を必要とする機能は、追加しない。** 2026-11-30 の決定(Issue #18 と #53 は、実施しないとしてクローズ)。
- このリポジトリの Markdown ファイルは、英語と日本語を同一ファイルに記載する(英語を先、日本語を後)。片方を変更したら、同じ変更でもう片方も更新する。

### 禁止事項

- 実動画・機密情報・API キー・認証情報をコミットしない。
- 元動画を変更・削除する実装にしない。
- 未実装・未検証の事柄を実装済みとして書かない(README・ドキュメントを含む)。

### 開発ルール

- `package-lock.json` をコミットし、`npm ci` で再現する。
- テスト素材は FFmpeg 等で生成できる短尺・権利問題のないものを使う。
- 単体テスト(ネットワーク・外部ツール不要)と結合テスト(外部ツール依存)を分ける。
- OS 固有パスに依存しない。Windows/macOS 専用の挙動は各 OS の CI で検証する。
- 作業は Issue と対応づけ、PR で提出する。
