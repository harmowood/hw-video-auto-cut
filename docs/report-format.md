# Report format / レポートの形式

[English](#english) | [日本語](#日本語)

## English

The JSON report describes what was analyzed and which parts are kept or removed (Issue #8). It is produced by `buildReport` / `reportToJson` in `src/report/report.ts`; the single-file CLI prints it to stdout with `--dry-run` and optional `--report json` (see [dry-run.md](dry-run.md)). The current schema version is **1**.

### Time

- **Frames are authoritative.** Every `*_frame` value is an integer index of a *timebase frame* (ADR 0001: the analysis frame rate, normally the video's average frame rate).
- **Intervals are half-open**: `[start_frame, end_frame)` includes `start_frame` and excludes `end_frame`. The length of an interval is `end_frame - start_frame`.
- **Seconds are derived**: `*_seconds = frame × den / num`, rounded to 6 decimals (half away from zero). They are for reading; never feed them back into a calculation, and the rounding error is at most 0.5 µs per value.
- `kept` and `removed` are in the time of the **source video**. `output_*` in each kept segment gives where that segment lies in the **output video** (kept segments are joined back to back, so output times start at 0 and are contiguous). With `removed_speed`, the fast-forwarded `removed` segments lie between them and have `output_*` too.

### Fields

| Field | Meaning |
| --- | --- |
| `schema_version` | Format version (integer). Increases when a field is removed or changes meaning; adding fields does not change it |
| `tool` | `name` and `version` of the program that wrote the report |
| `input` | `path` as given on the command line, `frames` analyzed, and `duration_seconds` |
| `timebase` | `num` / `den` (exact rational) and `fps` (the same as a float, for reading) |
| `mode` | `requested` (for example `auto`) and `used` (what was actually applied, for example `combined`) |
| `settings` | The resolved settings as `name: value`: thresholds, margins and minimum durations in frames, region, and so on. Values are strings, numbers, booleans, or `null`. With `--removed-speed`, `removed_audio` is `speed` or `mute` |
| `status` | `ok`; `all_kept` (nothing would be cut); `all_removed` (nothing is kept, so no video is written unless `removed_speed` is present) |
| `removed_speed` | Only with `--removed-speed`: the removed segments are shown at this speed instead of being cut |
| `summary` | `kept_frames`, `removed_frames`, `kept_seconds`, `removed_seconds`, `kept_ratio` (0..1), `kept_segments`, `removed_segments`; with `removed_speed` also `output_frames`, `output_seconds` |
| `kept` | The kept segments: source `start_frame`/`end_frame` (+ seconds) and the output `output_start_frame`/`output_end_frame` (+ seconds) |
| `removed` | The removed segments: source `start_frame`/`end_frame` (+ seconds); with `removed_speed` also the `output_*` fields |
| `warnings` | Objects with a stable machine-readable `code` and a human-readable `message`. Defined here: `all-removed`, `all-kept`. Others, such as a missing audio track, are added with the detection modes (Issue #5) |

Invariants: `kept_frames + removed_frames = input.frames`; every frame belongs to exactly one segment of `kept` or `removed`; segments are sorted and do not touch (adjacent segments of the same kind are merged); without `removed_speed`, the last kept segment's `output_end_frame` equals `kept_frames`; with it, the output ranges of `kept` and `removed` together cover `[0, output_frames)`, and a removed segment of n frames takes `ceil(n / removed_speed)` output frames.

### Example

The result of `(or audio motion)` on a 4-second clip at 30 fps (Auto-Editor 31.11.0's kept intervals for that case):

```json
{
  "schema_version": 1,
  "tool": {
    "name": "hwvac",
    "version": "0.0.0"
  },
  "input": {
    "path": "D:\\obs\\recording.mkv",
    "frames": 120,
    "duration_seconds": 4
  },
  "timebase": {
    "num": 30,
    "den": 1,
    "fps": 30
  },
  "mode": {
    "requested": "auto",
    "used": "combined"
  },
  "settings": {
    "threshold_audio": 0.04,
    "threshold_motion": 0.02,
    "margin_start_frames": 6,
    "margin_end_frames": 6,
    "min_cut_frames": 6,
    "min_clip_frames": 3
  },
  "status": "ok",
  "summary": {
    "kept_frames": 103,
    "removed_frames": 17,
    "kept_seconds": 3.433333,
    "removed_seconds": 0.566667,
    "kept_ratio": 0.858333,
    "kept_segments": 2,
    "removed_segments": 1
  },
  "kept": [
    {
      "start_frame": 0,
      "end_frame": 67,
      "start_seconds": 0,
      "end_seconds": 2.233333,
      "output_start_frame": 0,
      "output_end_frame": 67,
      "output_start_seconds": 0,
      "output_end_seconds": 2.233333
    },
    {
      "start_frame": 84,
      "end_frame": 120,
      "start_seconds": 2.8,
      "end_seconds": 4,
      "output_start_frame": 67,
      "output_end_frame": 103,
      "output_start_seconds": 2.233333,
      "output_end_seconds": 3.433333
    }
  ],
  "removed": [
    {
      "start_frame": 67,
      "end_frame": 84,
      "start_seconds": 2.233333,
      "end_seconds": 2.8
    }
  ],
  "warnings": []
}
```

## 日本語

JSON レポートは、何を解析し、どの部分を残し、どの部分を除外するかを表す(Issue #8)。`src/report/report.ts` の `buildReport` / `reportToJson` が出力する。単一ファイルのCLIは `--dry-run`（任意で `--report json`）により標準出力へ出す（[dry-run.md](dry-run.md) 参照）。現在のスキーマの版は **1**。

### 時刻

- **正は、フレーム番号。** すべての `*_frame` は、*タイムベースのフレーム*(ADR 0001: 解析のフレームレート。通常は動画の平均フレームレート)の整数の番号。
- **区間は半開**: `[start_frame, end_frame)` は、`start_frame` を含み、`end_frame` を含まない。区間の長さは `end_frame - start_frame`。
- **秒は導出値**: `*_seconds = フレーム × den / num` を、小数 6 桁に丸めた値(0.5 は 0 から遠い側)。読むためのもので、計算には戻さない。丸めの誤差は、1 つの値につき最大 0.5 µs。
- `kept` と `removed` は、**元の動画**の時刻。各 `kept` の `output_*` は、その区間が**出力の動画**のどこに入るか(残した区間は、隙間なくつなぐので、出力の時刻は 0 から連続する)。`removed_speed` があれば、早送りにした `removed` の区間が間に入り、それらにも `output_*` が付く。

### フィールド

| フィールド | 意味 |
| --- | --- |
| `schema_version` | 形式の版(整数)。フィールドの削除や意味の変更で上がる。フィールドの追加では変わらない |
| `tool` | レポートを書いたプログラムの `name` と `version` |
| `input` | コマンドラインで指定された `path`、解析した `frames`、`duration_seconds` |
| `timebase` | `num` / `den`(正確な有理数)と、読むための `fps`(浮動小数) |
| `mode` | `requested`(たとえば `auto`)と `used`(実際に使ったもの。たとえば `combined`) |
| `settings` | 解決後の設定を `名前: 値` で。閾値、フレーム単位の余白・最小区間、領域など。値は、文字列・数値・真偽値・`null`。`--removed-speed` の指定時は、`removed_audio` が `speed` か `mute` |
| `status` | `ok`、`all_kept`(何も切らない)、`all_removed`(何も残らない。`removed_speed` がなければ、動画は書かない) |
| `removed_speed` | `--removed-speed` の指定時だけ: 除外する区間を、カットせずにこの倍率で見せる |
| `summary` | `kept_frames`、`removed_frames`、`kept_seconds`、`removed_seconds`、`kept_ratio`(0〜1)、`kept_segments`、`removed_segments`。`removed_speed` があれば `output_frames`、`output_seconds` も |
| `kept` | 残す区間: 元の `start_frame`/`end_frame`(+ 秒)と、出力での `output_start_frame`/`output_end_frame`(+ 秒) |
| `removed` | 除外する区間: 元の `start_frame`/`end_frame`(+ 秒)。`removed_speed` があれば `output_*` も |
| `warnings` | 機械可読で安定した `code` と、人が読む `message` のオブジェクト。ここで定義: `all-removed`、`all-kept`。音声トラックがない場合などは、検出モード(Issue #5)と一緒に追加する |

不変条件: `kept_frames + removed_frames = input.frames`。すべてのフレームは、`kept` か `removed` のちょうど 1 つの区間に属する。区間は昇順で、接しない(隣り合う同じ種類の区間は結合する)。`removed_speed` がなければ、最後の残す区間の `output_end_frame` は `kept_frames` に等しい。あれば、`kept` と `removed` の出力の区間を合わせると `[0, output_frames)` を満たし、n フレームの除外区間は出力で `ceil(n / removed_speed)` フレームになる。

### 例

4 秒・30 fps の動画での `(or audio motion)` の結果(Auto-Editor 31.11.0 が、そのケースで出した保持区間):

```json
{
  "schema_version": 1,
  "tool": {
    "name": "hwvac",
    "version": "0.0.0"
  },
  "input": {
    "path": "D:\\obs\\recording.mkv",
    "frames": 120,
    "duration_seconds": 4
  },
  "timebase": {
    "num": 30,
    "den": 1,
    "fps": 30
  },
  "mode": {
    "requested": "auto",
    "used": "combined"
  },
  "settings": {
    "threshold_audio": 0.04,
    "threshold_motion": 0.02,
    "margin_start_frames": 6,
    "margin_end_frames": 6,
    "min_cut_frames": 6,
    "min_clip_frames": 3
  },
  "status": "ok",
  "summary": {
    "kept_frames": 103,
    "removed_frames": 17,
    "kept_seconds": 3.433333,
    "removed_seconds": 0.566667,
    "kept_ratio": 0.858333,
    "kept_segments": 2,
    "removed_segments": 1
  },
  "kept": [
    {
      "start_frame": 0,
      "end_frame": 67,
      "start_seconds": 0,
      "end_seconds": 2.233333,
      "output_start_frame": 0,
      "output_end_frame": 67,
      "output_start_seconds": 0,
      "output_end_seconds": 2.233333
    },
    {
      "start_frame": 84,
      "end_frame": 120,
      "start_seconds": 2.8,
      "end_seconds": 4,
      "output_start_frame": 67,
      "output_end_frame": 103,
      "output_start_seconds": 2.233333,
      "output_end_seconds": 3.433333
    }
  ],
  "removed": [
    {
      "start_frame": 67,
      "end_frame": 84,
      "start_seconds": 2.233333,
      "end_seconds": 2.8
    }
  ],
  "warnings": []
}
```
