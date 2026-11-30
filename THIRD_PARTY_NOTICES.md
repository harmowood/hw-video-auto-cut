# THIRD_PARTY_NOTICES

移植・利用する第三者のコードや依存物の由来とライセンスを記録します。移植が始まったら、ファイル単位で追記してください。

## Auto-Editor

| 項目 | 内容 |
| --- | --- |
| 参照元 | https://github.com/WyattBlue/auto-editor |
| 基準タグ・コミット | `31.11.0` / `5a4a5ee992eb45afaebbdc798ef7cfebd180c33f`(2026-11-28) |
| リポジトリ本体のライセンス | Unlicense(移植対象ごとに再確認が必要。`src/vendor/` と一部の `src/lib/` は別ライセンスで、移植しない。詳細は `docs/upstream-auto-editor.md`) |
| 移植範囲 | 未定(提案: `src/lib/editutil.nim` の余白・平滑化、動き/音声検出のアルゴリズム。詳細は `docs/upstream-auto-editor.md`)。現時点で移植したコードはない |
| 変更点 | 未定 |

## FFmpeg / ffprobe

| 項目 | 内容 |
| --- | --- |
| 公式情報 | https://ffmpeg.org/legal.html |
| 同梱の有無 | npm 配布物には同梱しない方針(自動取得) |
| ライセンス | 原則 LGPL 2.1 以降。GPL 対象オプションを有効にしたビルドには GPL が適用される。採用ビルドごとに確認が必要 |
| 配布元・版・SHA-256 | 未定 |

## npm 依存パッケージ

未導入。導入時に追記する。
