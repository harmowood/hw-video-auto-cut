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
| Ported scope | Ported (logic translated from Nim, file by file): `src/core/margin.ts` ← `mutMargin`, `src/core/smoothing.ts` ← `smoothing` (both `src/lib/editutil.nim`); `src/core/timebase.ts` ← `makeSaneTimebase` (`src/media.nim`); `src/core/units.ts` ← threshold/time parsing and Unorm16 conversion (`src/util/fun.nim`, `src/lib/dnorm16.nim`); `src/core/mask.ts` ← `or` / `and` / threshold decision (`src/edit.nim`); `src/core/region.ts` ← region cropping geometry (`src/analyze/motion.nim`) and Unorm24 packing (`src/lib/dnorm16.nim`). Re-implemented from the algorithm: `src/adapters/ffmpeg-video.ts` ← `src/analyze/motion.nim`, `src/adapters/ffmpeg-audio.ts` ← `src/analyze/audio.nim`. Data: `tests/golden/*.json` are outputs of Auto-Editor 31.11.0 run on generated clips. Scope decided in `docs/adr/0001-port-scope-and-data-flow.md`. |
| Changes | FFmpeg is driven as a CLI child process instead of linking libav; a bare duration number means seconds (upstream: frames); intervals are half-open frame ranges; otherwise the results are intended to be identical (verified: `docs/comparison-auto-editor.md`). Audio decoding optionally trims or pads PCM at sample precision to align stream start times; opt-in two-pole highpass/lowpass filters preprocess audio for analysis. |

### FFmpeg / ffprobe

| Item | Details |
| --- | --- |
| Official information | https://ffmpeg.org/legal.html |
| Bundled | Not bundled in the npm package (automatic download is planned) |
| License | Generally LGPL 2.1 or later. Builds with GPL-only options enabled are covered by the GPL. Check each adopted build. |
| Source, version, SHA-256 | Proposed in `docs/adr/0002-ffmpeg-acquisition.md`: GPL builds from BtbN/FFmpeg-Builds (Windows, Linux) and ffmpeg.martin-riedl.de (macOS); version 9.1; SHA-256 pins to be generated and verified |

### npm dependencies

None yet (no runtime dependencies). Add an entry here when a runtime dependency is introduced: the unit test `tests/unit/licenses.test.ts` fails if a runtime dependency is not listed in this file, or if any dependency has a license that is not on the allowed list (see `docs/development.md`).

## 日本語

移植・利用する第三者のコードや依存物の由来とライセンスを記録します。移植が始まったら、ファイル単位で追記してください。

### Auto-Editor

| 項目 | 内容 |
| --- | --- |
| 参照元 | https://github.com/WyattBlue/auto-editor |
| 基準タグ・コミット | `31.11.0` / `5a4a5ee992eb45afaebbdc798ef7cfebd180c33f`(2026-11-28) |
| リポジトリ本体のライセンス | Unlicense(移植対象ごとに再確認が必要。`src/vendor/` と一部の `src/lib/` は別ライセンスで、移植しない。詳細は `docs/upstream-auto-editor.md`) |
| 移植範囲 | 移植(Nim のロジックをファイル単位で翻訳): `src/core/margin.ts` ← `mutMargin`、`src/core/smoothing.ts` ← `smoothing`(どちらも `src/lib/editutil.nim`)、`src/core/timebase.ts` ← `makeSaneTimebase`(`src/media.nim`)、`src/core/units.ts` ← 閾値・時間の解析と Unorm16 変換(`src/util/fun.nim`、`src/lib/dnorm16.nim`)、`src/core/mask.ts` ← `or` / `and` / 閾値判定(`src/edit.nim`)、`src/core/region.ts` ← 領域の切り出しの幾何(`src/analyze/motion.nim`)と Unorm24 の量子化(`src/lib/dnorm16.nim`)。アルゴリズムからの再実装: `src/adapters/ffmpeg-video.ts` ← `src/analyze/motion.nim`、`src/adapters/ffmpeg-audio.ts` ← `src/analyze/audio.nim`。データ: `tests/golden/*.json` は、生成した動画に Auto-Editor 31.11.0 を実行した出力。範囲は `docs/adr/0001-port-scope-and-data-flow.md` で決定 |
| 変更点 | libav へのリンクではなく、FFmpeg を CLI の子プロセスとして動かす。単位なしの時間の数値は秒(upstream ではフレーム)。区間は半開のフレーム範囲。それ以外は、結果が同一になることを意図している(検証済み: `docs/comparison-auto-editor.md`)。音声デコードでは、任意で PCM をサンプル単位で切り詰め・無音追加し、ストリームの開始時刻を整列する。任意の2極highpass/lowpassで音声解析を前処理できる。 |

### FFmpeg / ffprobe

| 項目 | 内容 |
| --- | --- |
| 公式情報 | https://ffmpeg.org/legal.html |
| 同梱の有無 | npm 配布物には同梱しない方針(自動取得) |
| ライセンス | 原則 LGPL 2.1 以降。GPL 対象オプションを有効にしたビルドには GPL が適用される。採用ビルドごとに確認が必要 |
| 配布元・版・SHA-256 | `docs/adr/0002-ffmpeg-acquisition.md` で提案: GPL ビルドを、BtbN/FFmpeg-Builds(Windows、Linux)と ffmpeg.martin-riedl.de(macOS)から取得。版は 9.1。SHA-256 の固定値は、生成と検証がこれから |

### npm 依存パッケージ

未導入(実行時の依存はない)。実行時の依存を追加するときは、ここに追記する。実行時の依存がこのファイルに載っていない場合、または許可リストにないライセンスの依存がある場合は、単体テスト `tests/unit/licenses.test.ts` が失敗する(`docs/development.md` 参照)。
