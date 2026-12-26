# Dry-run CLI / dry-run CLI

## English

Refs #8, #6, #17. Build the checkout with `npm ci` and `npm run build`, then run:

```sh
node dist/cli/index.js recording.mp4 --dry-run --mode auto --motion-threshold 0.02 --audio-threshold 0.04 --no-cache --report json
```

This is a working single-file analysis command. **0.02/0.04 are examples, not calibrated recommended defaults**: both thresholds must be supplied explicitly until real-recording validation (#4, #16). `auto` is the default mode. JSON schema version 1 is printed to stdout by default; `--report edl` selects video-only CMX 3600 cuts ([EDL details](edl-export.md)). Selected mode and warnings go to stderr. Redirect stdout to a separate report path if desired, taking care not to overwrite the input with shell redirection. The CLI itself writes no video, and writes a report file only with `--report-file`. Default caching may write level entries; `--no-cache` bypasses those writes as well as reads.

Manual correction is available with repeatable `--keep` / `--cut` source ranges applied after smoothing; see [manual-overrides.md](manual-overrides.md).

Optional audio-analysis highpass/lowpass cutoffs are documented in [audio-bandpass.md](audio-bandpass.md). They do not filter output audio.

Supported options:

- `--mode motion|audio|combined|auto`; explicit `--motion-threshold`, `--audio-threshold` accept fractions, percentages, or dB via the existing parser (`--audio-threshold=-28dB` for a negative value).
- `--margin-before`, `--margin-after`, `--min-cut`, `--min-clip`: bare numbers/`s` are seconds, `ms` is milliseconds, `f` is integer frames. Defaults are zero. Negative margins use `--margin-before=-0.2s`; minimum lengths cannot be negative. Durations are converted using the input's rational timebase.
- `--removed-speed <2-64>`: plan to [fast-forward](cutting.md) the removed parts instead of cutting them, with `--removed-audio speed|mute` for their sound; the report then includes their output times. Not available with `--report edl`.
- `--audio-stream`: nonnegative index among audio tracks. A source with several tracks gets a [list of them](cutting.md) on stderr. `--region x,y,w,h`: fractions in [0,1] of the frame, limiting where motion is measured; it [does not hide or crop](cutting.md) anything in the output. `--width`: positive integer (default 400); `--blur`: nonnegative sigma (default 9).
- `--ffmpeg`, `--ffprobe`: executable paths, including spaces; processes receive argument arrays without a shell. `--no-cache` disables cache access. `--report json` is optional and selects the default format; `--report html` selects the offline preview, and `--report edl` with the optional `--drop-frame` (29.97/59.94 only) selects video EDL. Without the flags, `HWVAC_FFMPEG` and `HWVAC_FFPROBE` are used before `PATH`, as in `hwvac doctor`.
- `--report-file <file>`: write the selected report as UTF-8 to a new file instead of stdout. An existing file or a missing folder is an error (exit 1) before analysis starts. Prefer this to `>` in Windows PowerShell 5.1, which saves redirected text as UTF-16 and garbles non-ASCII paths in HTML.

Exactly one regular MP4/MKV/MOV/WebM file is accepted; symlinks, folders and batches are not supported here. A `--` separator allows an input name beginning with a dash. Unknown/duplicate non-repeatable options and malformed values fail before analysis (exit 2). Decode/probe/input failures exit 1 and emit no JSON. Successful analysis exits 0, including all-kept/all-removed outcomes: those are explicitly flagged by report status and warnings. Audio-only mode with entirely silent audio still fails safely. The source's identity and timebase are checked for changes during analysis.

Reports contain tool and decoder/probe versions, requested/effective mode, observed audio state, resolved Unorm16 thresholds, frame-based margins/minimum lengths, analysis parameters, actual crop coordinates (null for whole frame), kept/removed intervals and source-to-output mapping. See [report-format.md](report-format.md). There is no rendering step; the report's output timeline describes a planned cut. Full analysis still costs decoding: dry-run is not a quick metadata-only operation. Metadata is probed to resolve durations before detection and again inside detection. Long-recording cost remains unmeasured (#16).

To write the video or process a folder, use the [cut command](cutting.md). Automatic FFmpeg acquisition (#9) is not implemented. Local validation uses Linux / Node 24 / FFmpeg 7.1.5, with Windows/Linux in PR CI; macOS CI remains disabled.

## 日本語

Refs #8、#6、#17。チェックアウトで `npm ci`・`npm run build` を実行した後、次を実行します。

```sh
node dist/cli/index.js recording.mp4 --dry-run --mode auto --motion-threshold 0.02 --audio-threshold 0.04 --no-cache --report json
```

単一ファイルを解析する、実装済みのコマンドです。**0.02/0.04 は例で、調整済みの推奨既定値ではありません**。実録画検証(#4、#16)までは両閾値の明示指定が必要です。モードの既定は `auto` です。既定でスキーマ版1のJSONを標準出力へ、選択モードと警告を標準エラーへ出します。`--report edl` は映像のみのCMX 3600を出します（[EDLの詳細](edl-export.md)）。必要なら標準出力を別のレポートパスへリダイレクトできますが、シェルのリダイレクトで入力を上書きしないよう注意してください。CLI自体は動画を書かず、レポートファイルも `--report-file` の指定時だけ書きます。既定のキャッシュはレベルを保存しますが、`--no-cache` で読み書きとも省きます。

平滑化後に適用する元動画の手動範囲を、複数の `--keep`・`--cut` で指定できます。[manual-overrides.md](manual-overrides.md) 参照。

任意の音声解析highpass/lowpassは [audio-bandpass.md](audio-bandpass.md) を参照してください。出力音声をフィルターするものではありません。

対応オプション:

- `--mode motion|audio|combined|auto`。必須の `--motion-threshold`・`--audio-threshold` は、既存のパーサーによる割合・パーセント・dB指定に対応します（負値は `--audio-threshold=-28dB`）。
- `--margin-before`・`--margin-after`・`--min-cut`・`--min-clip`: 裸の数値と `s` は秒、`ms` はミリ秒、`f` は整数フレームです。既定はゼロ。負の余白は `--margin-before=-0.2s` と書き、最小区間長は負にできません。入力の有理数タイムベースで変換します。
- `--removed-speed <2-64>`: 除外する部分をカットせず[早送り](cutting.md)にする予定を立てます。その部分の音は `--removed-audio speed|mute` で選びます。レポートに、その部分の出力での時刻も入ります。`--report edl` では使えません。
- `--audio-stream`: 音声内の非負番号。複数トラックの動画では、[一覧](cutting.md)を標準エラーに出します。`--region x,y,w,h`: 動きを調べる矩形の範囲を、画面に対する [0,1] の割合で指定します。出力の[切り抜きや目隠しではありません](cutting.md)。`--width`: 正の整数（既定400）、`--blur`: 非負のsigma（既定9）。
- `--ffmpeg`・`--ffprobe`: 空白を含む実行パスに対応し、シェルなしの引数配列で起動します。`--no-cache` はキャッシュ読み書きを止めます。`--report json` は省略可能で、既定の形式です。`--report html` でオフラインのプレビュー、`--report edl` と任意の `--drop-frame`（29.97・59.94のみ）で映像EDLを選べます。指定がなければ、`hwvac doctor` と同じく `HWVAC_FFMPEG`・`HWVAC_FFPROBE`、`PATH` の順に使います。
- `--report-file <file>`: 選んだ形式のレポートを、標準出力の代わりに新しいファイルへUTF-8で保存します。既存のファイルや存在しないフォルダーは、解析前にエラー（終了1）とします。Windows PowerShell 5.1の `>` はUTF-16で保存し、HTML内の日本語パスなどが文字化けするため、こちらを使ってください。

通常のMP4/MKV/MOV/WebMファイルを1つ受け付け、リンク・フォルダー・一括入力は対象外です。ダッシュで始まる名前は `--` の後に置けます。未知・繰り返し不可の重複オプションや不正値は解析前に終了2、不正な入力・検査・デコード失敗は終了1とし、JSONは出しません。解析成功は全保持・全除外も終了0とし、レポートの状態・警告で明示します。audioモードの全編無音は安全側で失敗します。解析中の入力識別情報とタイムベースの変化も検査します。

レポートはツールとFFmpeg/ffprobeの版、指定・実際のモード、音声状態、解決済みUnorm16閾値、フレーム単位の余白・最小長、解析条件、実際のクロップ座標（全体ならnull）、保持・除外区間、元と出力の時刻対応を含みます。[report-format.md](report-format.md) も参照してください。書き出し工程はなく、出力側の時刻は予定です。dry-runもデコードが必要で、安価なメタデータ確認ではありません。時間指定の解決用にメタデータを検査し、検出処理内でも検査します。長尺のコストは未測定です(#16)。

動画の書き出しとフォルダーの処理には、[カットのコマンド](cutting.md) を使います。FFmpeg自動取得(#9)は未実装です。ローカル検証はLinux / Node 24 / FFmpeg 7.1.5で、Windows/LinuxはPR CI対象、macOS CIは無効です。

## HTML preview / HTMLプレビュー

Use `--report html` to write a standalone timeline preview to stdout. It includes source intervals, the removed percentage, warnings and up to six JPEG previews near cut boundaries. FFmpeg seeks locally and the document embeds the images for offline review. Thumbnail seeking can be approximate for variable frame rates. Save the output to a separate `.html` file and review the thumbnails before sharing.

`--report html` で、元動画の区間・削減率・警告・カット境界付近のJPEG画像（最大6枚）をまとめたHTMLを標準出力に出します。FFmpegはローカルでフレームを取得し、画像はオフラインで見られるようHTMLに埋め込みます。可変フレームレートではサムネイルの時刻が近似になる場合があります。別の `.html` ファイルへ保存し、共有する前に画像の内容を確認してください。

## Saved settings / 設定の保存

Pass `--config path/to/hwvac.config.json` to reuse settings. You can also pick `--profile live2d`, `commentary`, `game`, or `talk`. Profiles supply the detection mode (motion, combined, combined, and audio respectively). Supply both thresholds in the file or with CLI flags. Explicit flags override the config, which overrides the profile and built-in defaults. The report records the resolved settings and selected profile. Config is loaded only by explicit path.

`--config path/to/hwvac.config.json` で設定を再利用できます。`--profile live2d`・`commentary`・`game`・`talk` も指定でき、検出モードはそれぞれ motion・combined・combined・audio になります。両方の閾値は設定ファイルか引数で指定します。優先順は明示引数、設定ファイル、プロファイル、組み込み既定値です。レポートに解決した設定とプロファイルを記録し、ファイルは明示パスで読み込みます。

```json
{
  "schemaVersion": 1,
  "motion-threshold": "0.02",
  "audio-threshold": "0.04",
  "margin-before": "200ms"
}
```

Config accepts string values using the corresponding CLI option names for mode, thresholds, margins, minimum lengths, audio stream, audio highpass/lowpass, region, width and blur. Unknown keys and schema versions produce a usage error.

値は文字列で、キーは対応するCLIオプション名です。モード、閾値、余白、最小長、音声トラック、音声のhighpass・lowpass、領域、幅、ぼかしを指定できます。未知のキーやスキーマ版は引数エラーになります。

## Parallel analysis / 並行解析

`--parallel-analysis` lets combined and auto mode analyze the video and selected audio track concurrently when both are present. It uses the same thresholds and analysis cache as sequential execution. The default stays sequential. Concurrent decoding can increase CPU and memory use, and performance on long recordings still needs measurement.

`--parallel-analysis` を指定すると、音声トラックがある combined・auto モードで映像と音声を同時に解析します。閾値と解析キャッシュは順次実行と共通です。既定は順次実行です。同時実行ではCPUやメモリの使用量が増える場合があり、長尺での性能は今後測定します。
