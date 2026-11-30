# hw-video-auto-cut (`hwvac`)

[English](#english) | [日本語](#日本語)

## English

> **Status: pre-development (planning stage). Nothing is implemented yet.** Everything below describes the intended design, not working software.

This project aims to be a cross-platform CLI that detects low-motion and silent segments in long recordings (for example, OBS captures), removes the unneeded parts, and produces a cut video plus timing information (a JSON report) for review.

- Targets: silent Live2D production recordings, production videos with narration, and game streams
- Language: TypeScript, distributed via npm
- Platforms: Windows and macOS (officially supported); Linux (development and CI)
- External dependency: FFmpeg / ffprobe (planned to be installed automatically when a supported build is missing)
- Based on the source of [Auto-Editor](https://github.com/WyattBlue/auto-editor): the needed parts are ported to TypeScript and extended. Users are not required to install the Auto-Editor CLI.
- Videos are processed locally and never uploaded. The tool is meant to work entirely on your machine, apart from the external tools it needs (FFmpeg / ffprobe). **Features that require an AI model are out of scope** (decision of 2026-11-30).

### Caution

"Little motion" or "silence" does not mean "unneeded". Important still scenes or quiet speech may be removed by mistake. Reviewing the result with `--dry-run` first is recommended (planned).

### Roadmap and progress

Work items are tracked in [Issues](https://github.com/harmowood/hw-video-auto-cut/issues).

### Documents

- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute
- [AGENTS.md](AGENTS.md): shared rules for AI agents
- [SECURITY.md](SECURITY.md): reporting vulnerabilities
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): origins and licenses of third-party code and dependencies
- [CHANGELOG.md](CHANGELOG.md): change history
- [docs/](docs/): investigation records and design decisions

### License

[MIT](LICENSE). See `THIRD_PARTY_NOTICES.md` for the licenses of ported code and dependencies.

## 日本語

> **状態: 開発前(企画段階)。まだ実装されていません。** 以下は目指す設計であり、現時点で動作するものではありません。

OBS などで録画した長時間動画から、変化の少ない区間や無音区間を検出して不要な部分を省き、カット済み動画と確認用の時間情報(JSON レポート)を生成する、クロスプラットフォームの CLI を目指すプロジェクトです。

- 対象: 無音の Live2D 制作記録、声入りの制作動画、ゲーム実況
- 言語: TypeScript(npm で配布)
- 対応 OS: Windows / macOS(正式)、Linux(開発・CI)
- 外部依存: FFmpeg / ffprobe(対応版がなければ自動導入する方針)
- [Auto-Editor](https://github.com/WyattBlue/auto-editor) のソースを基に、必要部分を TypeScript へ移植・拡張する方針。利用者に Auto-Editor CLI の導入は求めません。
- 動画はローカルで処理し、クラウドへ送信しません。必要な外部ツール(FFmpeg / ffprobe)を除き、すべて手元のマシンで完結させる方針で、**AI のモデルを必要とする機能は、対象外**です(2026-11-30 の決定)。

### 注意

「動きが少ない・無音」は「不要」と同義ではありません。重要な静止場面や小声を誤って削る可能性があります。初回はプレビュー(`--dry-run`)での確認を推奨する予定です。

### ロードマップ・進捗

作業項目は [Issues](https://github.com/harmowood/hw-video-auto-cut/issues) で管理しています。

### ドキュメント

- [CONTRIBUTING.md](CONTRIBUTING.md): 貢献方法
- [AGENTS.md](AGENTS.md): AI エージェント向け共通ルール
- [SECURITY.md](SECURITY.md): 脆弱性の報告
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): 第三者コード・依存物の由来とライセンス
- [CHANGELOG.md](CHANGELOG.md): 変更履歴
- [docs/](docs/): 調査記録・設計判断

### ライセンス

[MIT](LICENSE)。移植元・依存物のライセンスは `THIRD_PARTY_NOTICES.md` を参照してください。
