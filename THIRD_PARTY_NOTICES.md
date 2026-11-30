# THIRD_PARTY_NOTICES

[English](#english) | [日本語](#日本語)

## English

This file records the origin and license of third-party code and dependencies that are ported or used. Add entries per file once porting begins.

### Auto-Editor

| Item | Details |
| --- | --- |
| Source | https://github.com/WyattBlue/auto-editor |
| Base tag / commit | `31.11.0` / `5a4a5ee992eb45afaebbdc798ef7cfebd180c33f` (2026-11-28) |
| License of the repository itself | Unlicense (re-check per ported file; `src/vendor/` and some of `src/lib/` use other licenses and are not ported — see `docs/upstream-auto-editor.md`) |
| Ported scope | Decided in `docs/adr/0001-port-scope-and-data-flow.md` (proposed): margin and smoothing logic, and the motion and audio level algorithms. No code has been ported yet. |
| Changes | None yet |

### FFmpeg / ffprobe

| Item | Details |
| --- | --- |
| Official information | https://ffmpeg.org/legal.html |
| Bundled | Not bundled in the npm package (automatic download is planned) |
| License | Generally LGPL 2.1 or later. Builds with GPL-only options enabled are covered by the GPL. Check each adopted build. |
| Source, version, SHA-256 | Proposed in `docs/adr/0002-ffmpeg-acquisition.md`: GPL builds from BtbN/FFmpeg-Builds (Windows, Linux) and ffmpeg.martin-riedl.de (macOS); version 9.1; SHA-256 pins to be generated and verified |

### npm dependencies

None yet. Add entries when dependencies are introduced.

## 日本語

移植・利用する第三者のコードや依存物の由来とライセンスを記録します。移植が始まったら、ファイル単位で追記してください。

### Auto-Editor

| 項目 | 内容 |
| --- | --- |
| 参照元 | https://github.com/WyattBlue/auto-editor |
| 基準タグ・コミット | `31.11.0` / `5a4a5ee992eb45afaebbdc798ef7cfebd180c33f`(2026-11-28) |
| リポジトリ本体のライセンス | Unlicense(移植対象ごとに再確認が必要。`src/vendor/` と一部の `src/lib/` は別ライセンスで、移植しない。詳細は `docs/upstream-auto-editor.md`) |
| 移植範囲 | `docs/adr/0001-port-scope-and-data-flow.md` で決定(提案中): 余白・平滑化のロジック、動き・音声の検出アルゴリズム。現時点で移植したコードはない |
| 変更点 | まだなし |

### FFmpeg / ffprobe

| 項目 | 内容 |
| --- | --- |
| 公式情報 | https://ffmpeg.org/legal.html |
| 同梱の有無 | npm 配布物には同梱しない方針(自動取得) |
| ライセンス | 原則 LGPL 2.1 以降。GPL 対象オプションを有効にしたビルドには GPL が適用される。採用ビルドごとに確認が必要 |
| 配布元・版・SHA-256 | `docs/adr/0002-ffmpeg-acquisition.md` で提案: GPL ビルドを、BtbN/FFmpeg-Builds(Windows、Linux)と ffmpeg.martin-riedl.de(macOS)から取得。版は 9.1。SHA-256 の固定値は、生成と検証がこれから |

### npm 依存パッケージ

未導入。導入時に追記する。
