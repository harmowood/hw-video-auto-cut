# Changelog

[English](#english) | [日本語](#日本語)

## English

Follows the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format and [SemVer](https://semver.org/).

### [Unreleased]

#### Added

- `--removed-speed <2-64>` fast-forwards the removed parts instead of cutting them, in the cut command and in dry-run reports. Their sound is sped up with its pitch unchanged, or silenced with `--removed-audio mute` ([cutting.md](docs/cutting.md); #43).

- Sources with several audio tracks get a list of names, peak levels, share of time above the audio threshold and identical or silent tracks, before cutting and in dry-run (#5, #16).

- Rendering accepts recordings with a few missing frames (common just before the end of OBS files) and shows the previous frame there; `filledFrames` reports the count (#7, #16).

- `hwvac <file or folder>` writes cut MP4s to `auto-cut/` or `--output-dir`, with `--recursive`, per-file failures, exit codes and Ctrl+C cleanup ([cutting.md](docs/cutting.md); #6, #7; real recordings unverified).

- Video-only CMX 3600 EDL export from final dry-run intervals (`--report edl`), with exact frame-count NDF/29.97/59.94 DF timecodes, 48/50/60 fps support, limits and metadata checks (#45; editor import/other formats pending).

- Manual source-time `--keep`/`--cut` ranges in dry-run, applied after smoothing with conflict/bounds checks and rebuilt report mappings (#42; report apply/export pending).

- Opt-in audio-analysis highpass/lowpass filters, dry-run flags, Nyquist validation, report parameters and filter-aware audio cache keys (#46; automatic threshold/BGM logic pending).

- Single-file `--dry-run` CLI producing native JSON reports with explicit thresholds, modes, durations, crop/track selection, decoder versions, `--no-cache` and `--report-file` (#8; video export/batch CLI pending).

- Detection now reuses raw motion/audio levels across threshold and margin changes, with decoder/stream/alignment-aware cache keys and an API bypass; `hwvac cache clear` removes entries (#41).

- Safe rendering API for SDR/CFR input: H.264/AAC MP4 cuts, validated private output, exclusive publication, source protection and cancellation cleanup, with a non-overwriting fallback for filesystems without hard links (#7; CLI/HDR/VFR pending).

- Filesystem input discovery and output preflight: recursive selection, generated/output exclusions, relative output structure, canonical collision checks and per-file failures (#6; CLI/stream validation/rendering pending).

- Detection modes (`motion`, `audio`, `combined`, `auto`) with silent-audio protection, track selection, structured results and warnings; CLI/report wiring remains pending (#5).

- Initial documents (README, AGENTS, CLAUDE, CONTRIBUTING, SECURITY, THIRD_PARTY_NOTICES)
- Auto-Editor investigation record (`docs/upstream-auto-editor.md`)
- Port scope and data-flow design (`docs/adr/0001-port-scope-and-data-flow.md`)
- FFmpeg / ffprobe discovery and acquisition design (`docs/adr/0002-ffmpeg-acquisition.md`)
- Rectangular region selection for motion analysis, identical to Auto-Editor's (`src/core/region.ts`)
- Provenance headers on ported files, kept in step with `THIRD_PARTY_NOTICES.md` by a test
- Dependency license check (allowed-license list and notices) as a unit test
- JSON report builder with a fixed schema (version 1), source and output time mapping, and all-kept / all-removed flags (`src/report/report.ts`, `docs/report-format.md`)
- Cache of analysis results (levels) keyed by file, analysis kind, and parameters, so thresholds can be tried again without analyzing again (`src/adapters/level-cache.ts`)
- Short audio fades at cut points, as an FFmpeg filter graph builder (`src/adapters/ffmpeg-audio-filter.ts`)
- CI: macOS is informational (Node 24 only) and `CI` is the single check to require; documentation-only changes skip the test jobs through a change-detection job, and `main` runs are never cancelled
- README: requirements, planned usage, known limitations; remote and offline environment guide
- Core logic ported from Auto-Editor (thresholds, `or`/`and` masks, margin, smoothing, intervals, timebase, units) and motion/audio level analysis through FFmpeg; verified against Auto-Editor 31.11.0 built from source (`docs/comparison-auto-editor.md`)
- Golden data from Auto-Editor (`tests/golden/`) and an opt-in exact comparison test

#### Fixed

- Cutting no longer fails on Windows when the output folder's path is longer than 260 characters (#6).
- Motion analysis no longer shifts when the times in a file do not start at zero (for example, AAC audio in MKV that starts 21 ms before the video shifted it by a frame); cutting such a file failed with `Source length does not match the supplied frame count` (#7, #16).
- Rendering joins video and audio separately, renumbers the joined frames and gives audio segments exact sample counts. Many cuts in files with rounded video timestamps (such as MKV with millisecond timestamps) could delay the audio and fail with `Output frame count validation failed`; NTSC frame rates could shift the audio by rounding (#7, #16).
- `hwvac doctor` accepts the two-character filter flags listed by FFmpeg 9.1 instead of reporting every filter as missing.

#### Changed

- Checking frame times now decodes on every CPU core, and cutting in `audio` mode does it once per source instead of twice; long recordings spend less time before encoding (#16).

- All Markdown files now contain English and Japanese in the same file

## 日本語

[Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) 形式、[SemVer](https://semver.org/lang/ja/) に従います。

### [Unreleased]

#### Added

- `--removed-speed <2〜64>` で、除外部分を、カットせずに早送りで残す。カットのコマンドと dry-run のレポートに対応。その部分の音は高さを変えずに速くし、`--removed-audio mute` で無音にもできる([cutting.md](docs/cutting.md)。#43)。

- 音声トラックが複数ある動画では、カットの前と dry-run で、各トラックの名前、最大音量、音声の閾値を超える時間の割合、同じ中身・無音のトラックを一覧表示する(#5、#16)。

- 少数のフレームが抜けた録画(OBS のファイルでは、末尾の直前によくある)も書き出しに対応し、直前のフレームで埋める。数は `filledFrames` で返す(#7、#16)。

- `hwvac <ファイルまたはフォルダー>` で、カット済みMP4を `auto-cut/` か `--output-dir` へ書き出し。`--recursive`、ファイル別の失敗、終了コード、Ctrl+C時の後片付けに対応([cutting.md](docs/cutting.md)。#6、#7。実録画は未検証)。

- 最終dry-run区間から映像のみのCMX 3600 EDL出力(`--report edl`)。NDF・29.97・59.94 DFのフレーム時刻、48/50/60fps対応、制限・メタデータを検証(#45。編集ソフト読み込み・他形式は未検証・未対応)。

- dry-runで元動画の手動範囲 `--keep`・`--cut` に対応。平滑化後に適用し、衝突・境界を検証してレポート時刻対応を再構築(#42。レポートからの再出力は残作業)。

- 任意の音声解析highpass/lowpass、dry-run指定、ナイキスト検証、レポート条件、フィルターを含む音声キャッシュキー(#46。自動閾値・BGM判定は残作業)。

- 単一ファイルの `--dry-run` CLI。明示閾値、モード、時間指定、領域・音声選択、デコーダー版、`--no-cache`、`--report-file` を指定しJSONレポートを返す(#8。動画出力・一括CLIは未接続)。

- 検出処理で動き・音声の生レベルを再利用し、閾値・余白の変更で再解析を省く。デコーダー・ストリーム・時刻差を含むキャッシュキー、API での無効化、`hwvac cache clear` による削除に対応(#41)。

- SDR・固定 FPS 向けの安全な書き出し API。H.264/AAC MP4 のカット、一時出力の検証、排他的な公開、入力保護、中断時の後片付け、ハードリンク非対応の出力先での上書きしない代替方式に対応(#7。CLI・HDR・VFR は残作業)。

- 入力探索と出力計画。再帰探索、生成物・出力先の除外、相対構造、実パスに基づく衝突検出、ファイル別の失敗に対応(#6。CLI・ストリーム検証・書き出しは未実装)。

- 検出モード(`motion`、`audio`、`combined`、`auto`)。無音時の保護、音声トラック指定、構造化した結果・警告。CLI・レポート接続は未実装(#5)。

- 初期ドキュメント(README、AGENTS、CLAUDE、CONTRIBUTING、SECURITY、THIRD_PARTY_NOTICES)
- Auto-Editor 調査記録(`docs/upstream-auto-editor.md`)
- 移植範囲とデータの流れの設計(`docs/adr/0001-port-scope-and-data-flow.md`)
- FFmpeg / ffprobe の検出と自動取得の設計(`docs/adr/0002-ffmpeg-acquisition.md`)
- 動き検出の矩形の領域指定。Auto-Editor と同一(`src/core/region.ts`)
- 移植したファイルの由来の表記と、`THIRD_PARTY_NOTICES.md` との整合を保つテスト
- 依存パッケージのライセンス検査(許可リストと notices の整合)の単体テスト
- JSON レポートの組み立て。固定したスキーマ(版 1)、元と出力の時刻の対応、全保持・全除外の識別(`src/report/report.ts`、`docs/report-format.md`)
- 解析結果(レベル)のキャッシュ。ファイル・解析の種類・パラメーターをキーにし、閾値を、再解析なしで試せる(`src/adapters/level-cache.ts`)
- カット点の短い音のフェード。FFmpeg のフィルターグラフの組み立て(`src/adapters/ffmpeg-audio-filter.ts`)
- CI: macOS は参考情報(Node 24 のみ)で、必須にするのは `CI` の 1 つ。文書だけの変更は、変更の判定のジョブにより、テストのジョブをスキップする。`main` の実行は、キャンセルしない
- README: 必要なもの、使い方(予定)、既知の制約。リモート・オフライン環境の手順
- Auto-Editor から移植したコアのロジック(閾値、`or`/`and` のマスク、余白、平滑化、区間、タイムベース、単位)と、FFmpeg を通した動き・音声のレベル解析。ソースからビルドした Auto-Editor 31.11.0 で検証(`docs/comparison-auto-editor.md`)
- Auto-Editor のゴールデンデータ(`tests/golden/`)と、任意参加の完全一致の比較テスト

#### Fixed

- 出力先フォルダーのパスが260文字を超えると、Windows でカットが失敗する問題を修正(#6)。
- ファイル内の時刻が0から始まらない動画で、動きの解析がずれる問題を修正(例: MKV の AAC 音声が映像より21ms先に始まると、1フレームずれた)。こうした動画のカットは `Source length does not match the supplied frame count` で失敗していた(#7、#16)。
- 映像と音声を別々に連結し、連結後のフレーム番号の振り直しと、音声区間のサンプル数の調整を行うようにした。映像の時刻が丸められたファイル(時刻がミリ秒単位のMKVなど)でカットが多いと、音声が遅れたり `Output frame count validation failed` で失敗したりする問題と、NTSCのフレームレートで丸めにより音声がずれうる問題を修正(#7、#16)。
- `hwvac doctor` が、FFmpeg 9.1 の2文字のフィルター記号を受け付けるようにした。全フィルターを不足と表示していた問題を修正。

#### Changed

- フレーム時刻の確認で、全CPUコアを使ってデコードするようにした。`audio` モードのカットでは、元動画1本につき2回行っていた確認を1回にした。長い録画で、エンコードを始めるまでの時間が短くなる(#16)。

- すべての Markdown ファイルを、英語と日本語を同一ファイルに記載する形式にした
