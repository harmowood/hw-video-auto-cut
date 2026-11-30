# ADR 0001: Port scope, data flow, and interval representation / 移植範囲・データの流れ・区間表現

[English](#english) | [日本語](#日本語)

## English

- Status: **Accepted** (2026-11-30, maintainer; Issue #3). The two **[Decision needed]** items below were accepted as proposed.
- Base: Auto-Editor `31.11.0` / `5a4a5ee992eb45afaebbdc798ef7cfebd180c33f` (see `docs/upstream-auto-editor.md`)
- Items marked **[Decision needed]** were the choices to confirm; both were accepted as proposed.

### 1. Context

Auto-Editor decodes media in-process through libav. This project runs FFmpeg/ffprobe as external CLI child processes (no native addon, nothing bundled) and implements the analysis in TypeScript. The design must reproduce Auto-Editor's keep/cut decisions closely enough to compare against it, while fitting Node.js and Windows/macOS/Linux.

### 2. Decision 1 — Port scope

| Upstream | Action | TypeScript module (planned) |
| --- | --- | --- |
| `analyze/motion.nim` (algorithm only) | Re-implement: FFmpeg filter graph + TS frame differencing | `src/adapters/ffmpeg-video.ts`, `src/core/motion.ts` |
| `analyze/audio.nim` (algorithm only) | Re-implement: FFmpeg PCM output + TS chunked peaks | `src/adapters/ffmpeg-audio.ts`, `src/core/audio-levels.ts` |
| `edit.nim` `orWithThreshold`, `evalEdit` (or/and subset) | Port | `src/core/mask.ts` |
| `lib/editutil.nim` `mutMargin`, `smoothing` | Port as-is | `src/core/margin.ts`, `src/core/smoothing.ts` |
| `media.nim` `makeSaneTimebase` | Port | `src/core/timebase.ts` |
| `util/fun.nim` `parseThres`, time-unit parsing, `toTb` | Port with changes (see §6) | `src/core/units.ts` |
| Rendering, transitions, effects, actions, subtitles, transcription, imports/exports, vendored code | Not ported | — (rendering: Issue #7) |

What is *not* ported is final: the project keeps only "keep/cut by motion and/or audio". Everything else in Auto-Editor is out of scope.

### 3. Decision 2 — Roles and data flow

| Component | Responsibility |
| --- | --- |
| TypeScript CLI | Input validation, discovery, job control, running analysis, mask/interval logic, report, orchestrating FFmpeg |
| `ffprobe` (JSON) | Stream info: video/audio streams, `avg_frame_rate`, `start_time`, `duration`, `nb_frames`, channel layout, sample rate |
| `ffmpeg` (video analysis process) | Decode, scale, gray conversion, blur; write raw gray frames to stdout |
| `ffmpeg` (audio analysis process) | Decode and convert to interleaved signed 16-bit PCM at the source sample rate; write to stdout |
| `ffmpeg` (render process, Issue #7) | Produce the output from the kept intervals |

```text
input ──ffprobe──▶ media info (JSON) ──▶ timebase tb
  │
  ├─ ffmpeg video ──▶ raw gray frames ─▶ TS: per-frame diff ratio ─▶ motion levels ─┐
  │                    (+ frame timestamps)                                          ├─▶ threshold ─▶ masks ─OR─▶ margin ─▶ smoothing ─▶ kept intervals ─▶ report / render
  └─ ffmpeg audio ──▶ s16le PCM ─▶ TS: per-chunk peak ─▶ audio levels ──────────────┘
```

Rules:

- All child processes are started with argument arrays and no shell. Raw data flows through stdout with Node stream back-pressure; frames are never buffered whole-file.
- The video and audio analyses run as **two separate FFmpeg processes**. A single process with an extra pipe (`pipe:3`) is not used because extra file descriptors are not portable to Windows.
- Frames/chunks are consumed incrementally; memory use is constant regardless of video length.
- One input file is processed at a time by default; the two analyses of one file may run concurrently (optimization, decided in Issue #4/#16).
- Analysis needs no npm runtime dependency. The pure logic (`src/core/`) has no I/O so it can be unit-tested without FFmpeg.

#### Video analysis

Upstream chain: `scale=<width>:-1,format=gray,gblur=sigma=<blur>` (defaults width 400, blur 9; blur 0 omits gblur). Planned command (arguments as an array):

```text
ffmpeg -v info -nostats -i <input> -map 0:v:<n> \
  -vf "[crop=<w>:<h>:<x>:<y>,]scale=<width>:-1,format=gray[,gblur=sigma=<blur>],showinfo" \
  -fps_mode passthrough -f rawvideo -pix_fmt gray pipe:1
```

- Frame size: measure the bytes of the first output frame (`w×h` bytes) instead of predicting the scaler's rounding, then split stdout into frames of that size.
- Frame timestamps: `-fps_mode passthrough` keeps source frames unchanged; `showinfo` on stderr prints `pts_time` per frame, in order. The level for frame *i* is placed at index `round((pts − startPts) × tb)`; missing indexes between two frames repeat the previous level (this is upstream's gap fill). `-fps_mode cfr` / the `fps` filter is **not** used because it would duplicate frames and give 0 for the duplicates.
- Level: `round(differentPixels / totalPixels × 65535)` (Unorm16). The first frame is 0. Pixels are compared by exact equality, like upstream.
- The first frame after a resolution change resets the comparison (not expected for OBS recordings; to be checked in Issue #16).
- Region (`x,y,w,h` as ratios) maps to a `crop` before `scale`, with the same even-number snapping as upstream.

#### Audio analysis

```text
ffmpeg -v error -nostats -i <input> -map 0:a:<n> -f s16le -acodec pcm_s16le pipe:1
```

(keeps the source sample rate and channel layout; sample rate and channel count come from ffprobe)

- Chunk size per timebase frame is `sampleRate / tb` samples, using upstream's accumulated rounding error so chunks stay aligned over time.
- Level of a chunk: max absolute sample over all channels (or the selected channel) divided by 32767, quantized to Unorm16. A partial last chunk counts.
- No audio track, or all-silent audio: the mask is all `false`. The CLI layer (not this layer) decides whether that is an error or a warning (Issue #5).

### 4. Decision 3 — Analysis unit and timebase

- The analysis unit is the **timebase frame**. `tb` = the first input's video average frame rate normalized by upstream's `makeSaneTimebase` (rounded to 2 decimals; NTSC rates become `n×1000/1001`); 30/1 when there is no video or no valid rate. It can be overridden by an option.
- `tb` is stored as an integer rational `{num, den}`; levels, masks, and intervals are indexed by integer frame index.
- Audio-only input uses the default or user-specified `tb`.
- Differences from upstream are noted: upstream's audio levels ignore the audio stream's start offset, while its motion levels subtract the video start PTS. The first version copies this behavior and flags it in the report when the offsets differ.

### 5. Decision 4 — Interval representation

- Canonical form: **half-open intervals `[start, end)` over integer timebase frame indexes**, sorted, non-overlapping, non-adjacent (adjacent runs are merged).
- The report (Issue #8) stores both the integers (`start_frame`, `end_frame`) and the timebase `{num, den}`, plus convenience seconds `start_seconds = start_frame × den / num` as a JSON number rounded to **6 decimals**. The integers are authoritative; the seconds are derived and never fed back.
- Rounding rule: round half away from zero (upstream/Nim `round`), implemented explicitly because `Math.round` rounds half toward +∞. Used for duration → frames conversion and for `pts → index`.
- Output time mapping: `output_start` of each kept interval = sum of the lengths of the previous kept intervals (in frames), converted to seconds the same way.
- Intervals are clipped to the media length. Boundary rounding error is at most half a timebase frame; the report states `tb`, so consumers can compute the bound.
- Cutting in the renderer uses exact rational seconds (`frame × den / num`), not the rounded decimals (Issue #7).

### 6. Decision 5 — Threshold and duration units, and order of application

Order (same as upstream `conductor.nim`): per-method **threshold → mask**, then **OR** of masks, then **margin**, then **smoothing** (mincut, minclip, repeated to convergence).

- **Threshold**: a number in 0–1; also accepts `%` and `dB` (`10^(dB/20)`). Compared on the Unorm16 scale: `level >= round(threshold × 65535)` with both sides quantized like upstream.
- **Duration** (margin, mincut, minclip): `<number>s`, `<number>ms`, and `<number>f` (frames). **[Decision needed]** A bare number means **seconds** in this project; in upstream a bare number means frames. This is a deliberate difference for usability and is stated in the CLI help. The comparison harness in Issue #4 always passes explicit units, so the difference does not affect comparisons. Alternative: require a unit (reject bare numbers).
- Seconds → frames: `round(seconds × tb)` (round half away from zero).
- Margin accepts `start,end`; negative values shrink. Margin is computed from the original run boundaries, exactly like upstream's `mutMargin`.
- Combining masks of different lengths follows upstream's `(or ...)` / `(and ...)` expressions: `or` is as long as the longest mask and pads the shorter ones with `false` (the tail is kept); `and` is as long as the shortest. **Correction (2026-11-30):** an earlier version of this ADR said upstream truncates to the shorter mask when OR-ing. That was wrong: truncation is the behavior of the separate `orWithThreshold` path (several audio tracks inside one method), not of the `or` expression, which was checked in `src/edit.nim` and by the reference run. The implementation (`orMasks`) matches the reference.

### 7. Decision 6 — Comparison basis with the existing implementation

- Reference: Auto-Editor `31.11.0`. Its `levels` subcommand prints the per-frame levels (audio, motion) and the edited timeline can be exported, so both levels and final intervals can be compared. The reference binary was **built from source** at the pinned commit (Nim 2.2.14 and FFmpeg n9.1, both built from their GitHub tags; `--version` prints `31.11.0`). The procedure and results are in `docs/comparison-auto-editor.md`.
- Test media (generated with FFmpeg only; recipes will be scripted in Issue #11): (a) video without audio (moving part + static part); (b) video with silent audio; (c) video with audio (tone bursts) and moving/static parts misaligned; (d) multi-audio-track; (e) variable frame rate; (f) 29.97 fps; (g) very short clip; (h) all-keep / all-cut cases.
- Acceptance for Issue #4: levels equal, or differences explained and bounded; final kept intervals identical, or boundary differences of at most 1 frame with a recorded cause. Anything larger is investigated before moving on. **Result:** levels are exactly equal and the 7 recorded cases give identical kept intervals (see `docs/comparison-auto-editor.md`).

### 8. Feasibility check (prototype, not committed)

A throwaway script on FFmpeg 6.1.1 and Node 22 with a generated clip (2 s moving test pattern + 2 s static gray, 640×360, 30 fps):

- The raw gray stream came to exactly 120 frames × 400×225 bytes, matching `nb_frames`.
- `showinfo` printed 120 per-frame lines with `pts_time` and `s:400x225`, in the same order as the frames.
- A 20-line Node loop computing the differing-pixel ratio gave 120 levels; with threshold 0.02 the kept run was frames 1–60 (the moving part), as expected.
- **Risk found**: gray conversion differs by route. `scale,format=gray` and `setparams=colorspace=unknown,scale,format=gray` gave identical bytes, but `extractplanes=y,scale` gave different bytes (likely a range conversion). **Resolved in Issue #4:** `scale=400:-1,format=gray,gblur=sigma=9` reproduces Auto-Editor's levels exactly (with FFmpeg n9.1); `extractplanes` does not and is rejected.
- `showinfo`'s `pts_time` has about 7 significant digits; this is enough to round to a frame index at common frame rates for normal recording lengths, but must be rechecked for very long, high-frame-rate input (Issue #16).

### 9. Open items

- ~~Choose the video gray route by comparison (Issue #4).~~ Done: `scale,format=gray`.
- Segment export strategy for hundreds or thousands of intervals (a filter script file vs. segment-wise encode and concat) is left to Issue #7.
- The two **[Decision needed]** items were accepted; the mask-length one became moot after the correction in §6.

## 日本語

- 状態: **承認済み**(2026-11-30、メンテナー。Issue #3)。下の 2 つの **[要決定]** は、提案どおり承認された。
- 基準: Auto-Editor `31.11.0` / `5a4a5ee992eb45afaebbdc798ef7cfebd180c33f`(`docs/upstream-auto-editor.md` 参照)
- **[要決定]** は確認が必要だった選択で、どちらも提案どおり承認された。

### 1. 背景

Auto-Editor は libav でプロセス内デコードを行う。本プロジェクトは FFmpeg/ffprobe を外部の CLI 子プロセスとして実行し(ネイティブアドオンなし、同梱なし)、解析を TypeScript で実装する。Auto-Editor の保持/除外の判定を比較できる程度に再現しつつ、Node.js と Windows/macOS/Linux に合う設計にする必要がある。

### 2. 決定 1 — 移植範囲

| upstream | 扱い | TypeScript モジュール(予定) |
| --- | --- | --- |
| `analyze/motion.nim`(アルゴリズムのみ) | 再実装: FFmpeg のフィルターグラフ + TS でのフレーム差分 | `src/adapters/ffmpeg-video.ts`、`src/core/motion.ts` |
| `analyze/audio.nim`(アルゴリズムのみ) | 再実装: FFmpeg の PCM 出力 + TS でのチャンク別ピーク | `src/adapters/ffmpeg-audio.ts`、`src/core/audio-levels.ts` |
| `edit.nim` の `orWithThreshold`、`evalEdit`(or/and の範囲) | 移植 | `src/core/mask.ts` |
| `lib/editutil.nim` の `mutMargin`、`smoothing` | そのまま移植 | `src/core/margin.ts`、`src/core/smoothing.ts` |
| `media.nim` の `makeSaneTimebase` | 移植 | `src/core/timebase.ts` |
| `util/fun.nim` の `parseThres`、時間単位の解析、`toTb` | 変更付きで移植(§6) | `src/core/units.ts` |
| 書き出し、遷移、エフェクト、アクション、字幕、文字起こし、入出力形式、ベンダーコード | 移植しない | —(書き出しは Issue #7) |

移植しないものは確定とする。本プロジェクトは「動き・音声による保持/除外」だけを持つ。Auto-Editor のそれ以外の機能は対象外。

### 3. 決定 2 — 役割分担とデータの流れ

| 構成要素 | 役割 |
| --- | --- |
| TypeScript CLI | 入力検証、探索、ジョブ管理、解析の実行、マスク・区間ロジック、レポート、FFmpeg の制御 |
| `ffprobe`(JSON) | ストリーム情報: 映像/音声ストリーム、`avg_frame_rate`、`start_time`、`duration`、`nb_frames`、チャンネルレイアウト、サンプルレート |
| `ffmpeg`(映像解析プロセス) | デコード、scale、gray 変換、blur。生の gray フレームを stdout へ出力 |
| `ffmpeg`(音声解析プロセス) | デコードし、元のサンプルレートのまま、インターリーブの符号付き 16bit PCM に変換して stdout へ出力 |
| `ffmpeg`(書き出しプロセス、Issue #7) | 保持区間から出力を生成 |

```text
入力 ──ffprobe──▶ メディア情報(JSON) ──▶ タイムベース tb
  │
  ├─ ffmpeg 映像 ──▶ 生 gray フレーム ─▶ TS: フレーム差分率 ─▶ 動きレベル ─┐
  │                  (+ フレーム時刻)                                      ├─▶ 閾値 ─▶ マスク ─OR─▶ 余白 ─▶ 平滑化 ─▶ 保持区間 ─▶ レポート / 書き出し
  └─ ffmpeg 音声 ──▶ s16le PCM ─▶ TS: チャンク別ピーク ─▶ 音声レベル ─────┘
```

規則:

- 子プロセスはすべて引数の配列で起動し、シェルを使わない。生データは stdout を通し、Node のストリームのバックプレッシャーに従う。動画全体をバッファしない。
- 映像解析と音声解析は **別々の FFmpeg プロセス**として実行する。追加パイプ(`pipe:3`)を使う 1 プロセス構成は、追加のファイル記述子が Windows で移植性を持たないため採用しない。
- フレーム/チャンクは逐次処理し、動画の長さに関わらずメモリ使用量は一定にする。
- 既定では 1 ファイルずつ処理する。同一ファイルの 2 つの解析は並行実行してよい(最適化。Issue #4/#16 で決める)。
- 解析に npm の実行時依存は不要。純粋なロジック(`src/core/`)は I/O を持たず、FFmpeg なしで単体テストできる。

#### 映像解析

upstream のフィルター: `scale=<width>:-1,format=gray,gblur=sigma=<blur>`(既定は width 400、blur 9。blur 0 なら gblur を省く)。予定コマンド(引数は配列):

```text
ffmpeg -v info -nostats -i <input> -map 0:v:<n> \
  -vf "[crop=<w>:<h>:<x>:<y>,]scale=<width>:-1,format=gray[,gblur=sigma=<blur>],showinfo" \
  -fps_mode passthrough -f rawvideo -pix_fmt gray pipe:1
```

- フレームサイズ: スケーラーの丸めを予測せず、最初の出力フレームのバイト数(`w×h`)を測り、その大きさで stdout を分割する。
- フレーム時刻: `-fps_mode passthrough` でソースのフレームを変えずに通し、stderr の `showinfo` がフレームごと・順番どおりに `pts_time` を出す。フレーム *i* のレベルは `round((pts − startPts) × tb)` の位置に置き、2 つのフレームの間で欠けたインデックスは直前のレベルを繰り返す(upstream と同じ埋め方)。`-fps_mode cfr` や `fps` フィルターは、フレームを複製して複製分が 0 になるため**使わない**。
- レベル: `round(異なる画素数 / 全画素数 × 65535)`(Unorm16)。最初のフレームは 0。画素は upstream と同じく完全一致で比較する。
- 解像度が途中で変わった場合は、その最初のフレームで比較をやり直す(OBS 録画では想定しない。Issue #16 で確認)。
- 領域(`x,y,w,h` の比率)は、scale の前の `crop` に対応させ、upstream と同じ偶数への丸めを行う。

#### 音声解析

```text
ffmpeg -v error -nostats -i <input> -map 0:a:<n> -f s16le -acodec pcm_s16le pipe:1
```

(元のサンプルレートとチャンネルレイアウトを保つ。サンプルレートとチャンネル数は ffprobe から取得)

- タイムベース 1 フレームあたりのチャンクは `sampleRate / tb` サンプル。upstream と同じ累積丸め誤差の補正で、チャンクが時間とともにずれないようにする。
- チャンクのレベル: 全チャンネル(または選択チャンネル)の絶対値最大 / 32767 を Unorm16 に量子化。最後の半端なチャンクも数える。
- 音声トラックなし、または全編無音の場合: マスクは全て `false`。これをエラーにするか警告にするかは、この層ではなく CLI 層が決める(Issue #5)。

### 4. 決定 3 — 解析の単位とタイムベース

- 解析の単位は**タイムベースのフレーム**。`tb` は、最初の入力の映像の平均フレームレートを upstream の `makeSaneTimebase` で整えた値(小数 2 桁に丸め、NTSC レートは `n×1000/1001` にする)。映像がない、または有効なレートがない場合は 30/1。オプションで上書きできる。
- `tb` は整数の有理数 `{num, den}` で保持し、レベル・マスク・区間は整数のフレーム番号で扱う。
- 音声のみの入力は、既定値またはユーザー指定の `tb` を使う。
- upstream との違いを記録しておく: upstream の音声レベルは音声ストリームの開始オフセットを無視し、動きのレベルは映像の開始 PTS を引く。初版はこの挙動を踏襲し、両者のオフセットが異なる場合はレポートに警告として記録する。

### 5. 決定 4 — 区間表現

- 正規形: **整数のタイムベースフレーム番号に対する半開区間 `[start, end)`**。昇順、重複なし、隣接なし(隣り合う区間は結合)。
- レポート(Issue #8)は、整数(`start_frame`、`end_frame`)とタイムベース `{num, den}` を保存し、補助として `start_seconds = start_frame × den / num` を **小数 6 桁**に丸めた JSON の数値で併記する。正は整数で、秒は導出値であり、逆方向には使わない。
- 丸め規則: 四捨五入(0.5 は 0 から遠い側。upstream/Nim の `round` と同じ)。`Math.round` は 0.5 を +∞ 側へ丸めるため、明示的に実装する。時間 → フレームの変換と `pts → インデックス` に使う。
- 出力時刻への対応: 各保持区間の `output_start` は、それより前の保持区間の長さ(フレーム数)の合計を、同じ方法で秒に変換した値。
- 区間はメディアの長さで切り詰める。境界の丸め誤差は最大でタイムベース 0.5 フレーム。レポートに `tb` を記すので、利用側で上限を計算できる。
- 書き出し時のカットは、丸めた小数ではなく正確な有理数の秒(`frame × den / num`)で行う(Issue #7)。

### 6. 決定 5 — 閾値・時間の単位と適用順序

適用順序(upstream の `conductor.nim` と同じ): 検出方法ごとの**閾値 → マスク**、次にマスクの **OR**、次に**余白**、次に**平滑化**(mincut、minclip。収束するまで繰り返す)。

- **閾値**: 0〜1 の数値。`%` と `dB`(`10^(dB/20)`)も受け付ける。比較は Unorm16 の尺度で行う: `level >= round(threshold × 65535)`。両辺とも upstream と同じ方法で量子化する。
- **時間**(余白、mincut、minclip): `<数値>s`、`<数値>ms`、`<数値>f`(フレーム)。**[要決定]** 単位なしの数値は、本プロジェクトでは**秒**とする。upstream では単位なしの数値はフレーム数。使いやすさのための意図的な違いで、CLI ヘルプに明記する。Issue #4 の比較用ハーネスは常に単位を明示するので、比較には影響しない。代替案: 単位を必須にし、単位なしの数値は拒否する。
- 秒 → フレーム: `round(seconds × tb)`(0.5 は 0 から遠い側)。
- 余白は `開始,終了` の形式で、負の値は縮める。余白は、upstream の `mutMargin` と同じく、変更前の区間境界から計算する。
- 長さの違うマスクの合成は、upstream の `(or ...)` / `(and ...)` の式に従う: `or` は最も長いマスクの長さにし、短いものを `false` で埋める(末尾が残る)。`and` は最も短いマスクの長さにする。**訂正(2026-11-30):** この ADR の以前の版は、「upstream は OR のとき短い方に切り詰める」と書いていたが、誤りだった。切り詰めは、別の経路 `orWithThreshold`(1 つの検出方法の中で複数の音声トラックを合成するとき)の挙動で、`or` の式ではない。`src/edit.nim` と基準の実行で確認した。実装(`orMasks`)は基準と一致する。

### 7. 決定 6 — 既存実装との比較の基準

- 基準: Auto-Editor `31.11.0`。`levels` サブコマンドがフレームごとのレベル(音声、動き)を出力し、編集後のタイムラインも書き出せるので、レベルと最終区間の両方を比較できる。基準のバイナリは、固定したコミットから**ソースビルド**した(Nim 2.2.14 と FFmpeg n9.1 を、どちらも GitHub のタグからビルド。`--version` は `31.11.0`)。手順と結果は `docs/comparison-auto-editor.md` にある。
- 試験素材(FFmpeg だけで生成する。生成手順は Issue #11 でスクリプト化): (a) 音声なしの映像(動く部分 + 静止部分)、(b) 無音の音声付き映像、(c) 音声(トーンのバースト)付きで、動く/静止の区間と音声の区間をずらしたもの、(d) 複数音声トラック、(e) 可変フレームレート、(f) 29.97 fps、(g) 極端に短い動画、(h) 全保持・全除外のケース。
- Issue #4 の合格条件: レベルが一致する、または差異の原因が説明でき範囲が限定されている。最終的な保持区間が同一、または境界の差が 1 フレーム以内で原因が記録されている。それ以上の差は、先へ進む前に調査する。**結果:** レベルは完全に一致し、記録した 7 ケースの保持区間も同一(`docs/comparison-auto-editor.md` 参照)。

### 8. 実現性の確認(試作。コミットしない)

FFmpeg 6.1.1 と Node 22 上で、生成した動画(動くテストパターン 2 秒 + 静止グレー 2 秒、640×360、30 fps)に対し、使い捨てのスクリプトで確認した。

- 生の gray ストリームは、ちょうど 120 フレーム × 400×225 バイトで、`nb_frames` と一致した。
- `showinfo` が、フレームと同じ順序で、`pts_time` と `s:400x225` を含む 120 行を出力した。
- 20 行ほどの Node のループで、異なる画素の割合を計算し、120 個のレベルを得た。閾値 0.02 で、保持区間は 1〜60 フレーム(動く部分)になり、期待どおりだった。
- **見つかったリスク**: gray への変換が経路によって異なる。`scale,format=gray` と `setparams=colorspace=unknown,scale,format=gray` はバイト列が一致したが、`extractplanes=y,scale` は異なった(レンジ変換のためと推測)。**Issue #4 で解決:** `scale=400:-1,format=gray,gblur=sigma=9` が、Auto-Editor のレベルを(FFmpeg n9.1 で)完全に再現する。`extractplanes` は再現せず、採用しない。
- `showinfo` の `pts_time` は有効数字が約 7 桁。一般的なフレームレートと通常の録画長なら、フレーム番号に丸めるには十分だが、非常に長く高フレームレートの入力では再確認が必要(Issue #16)。

### 9. 未決事項

- ~~映像の gray 変換の経路を、比較で決める(Issue #4)。~~ 完了: `scale,format=gray`。
- 数百〜数千の区間を書き出す方式(フィルタースクリプトファイル、または区間ごとのエンコード + 連結)は Issue #7 に委ねる。
- 上記の 2 つの **[要決定]** は承認された。マスクの長さの件は、§6 の訂正により、問題でなくなった。
