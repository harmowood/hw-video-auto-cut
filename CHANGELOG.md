# Changelog

[English](#english) | [日本語](#日本語)

## English

Follows the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format and [SemVer](https://semver.org/).

### [Unreleased]

#### Added

- Initial documents (README, AGENTS, CLAUDE, CONTRIBUTING, SECURITY, THIRD_PARTY_NOTICES)
- Auto-Editor investigation record (`docs/upstream-auto-editor.md`)
- Port scope and data-flow design (`docs/adr/0001-port-scope-and-data-flow.md`)
- FFmpeg / ffprobe discovery and acquisition design (`docs/adr/0002-ffmpeg-acquisition.md`)
- Core logic ported from Auto-Editor (thresholds, `or`/`and` masks, margin, smoothing, intervals, timebase, units) and motion/audio level analysis through FFmpeg; verified against Auto-Editor 31.11.0 built from source (`docs/comparison-auto-editor.md`)
- Golden data from Auto-Editor (`tests/golden/`) and an opt-in exact comparison test

#### Changed

- All Markdown files now contain English and Japanese in the same file

## 日本語

[Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) 形式、[SemVer](https://semver.org/lang/ja/) に従います。

### [Unreleased]

#### Added

- 初期ドキュメント(README、AGENTS、CLAUDE、CONTRIBUTING、SECURITY、THIRD_PARTY_NOTICES)
- Auto-Editor 調査記録(`docs/upstream-auto-editor.md`)
- 移植範囲とデータの流れの設計(`docs/adr/0001-port-scope-and-data-flow.md`)
- FFmpeg / ffprobe の検出と自動取得の設計(`docs/adr/0002-ffmpeg-acquisition.md`)
- Auto-Editor から移植したコアのロジック(閾値、`or`/`and` のマスク、余白、平滑化、区間、タイムベース、単位)と、FFmpeg を通した動き・音声のレベル解析。ソースからビルドした Auto-Editor 31.11.0 で検証(`docs/comparison-auto-editor.md`)
- Auto-Editor のゴールデンデータ(`tests/golden/`)と、任意参加の完全一致の比較テスト

#### Changed

- すべての Markdown ファイルを、英語と日本語を同一ファイルに記載する形式にした
