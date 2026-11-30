# Auto-Editor investigation record / Auto-Editor 調査記録

[English](#english) | [日本語](#日本語)

## English

Result of the investigation for Issue #2. Facts were confirmed by reading the source at the base commit. Items marked "proposal" are not yet decided and are settled in review.

### Baseline

| Item | Details |
| --- | --- |
| Source | https://github.com/WyattBlue/auto-editor |
| Base tag | `31.11.0` (2026-11-28) |
| Base commit | `5a4a5ee992eb45afaebbdc798ef7cfebd180c33f` |
| Upstream HEAD at investigation time | `433d261da74caeefe5abee04a0f687e1edbabd00` (2026-11-29, newer than the tag) |
| License | The repository itself is Unlicense (public domain) |
| Language | Nim (`nim >= 2.2.2`), about 34,000 lines |

The baseline is a release tag, not the unreleased HEAD.

### Key premise: Auto-Editor links libav directly, not the FFmpeg CLI

`src/av.nim` and `src/ffmpeg.nim` call libavformat / libavcodec / libavfilter / libswscale / libswresample directly. Video decoding, scale, gray conversion, and gblur, as well as audio decoding and S16 resampling, all happen in-process.

To do the same from TypeScript (Node.js) you need either native bindings or FFmpeg/ffprobe child processes with raw data piped back. This project's policy is "FFmpeg/ffprobe as an external dependency, run as CLI child processes", so the design assumes the latter (see `docs/adr/0001-port-scope-and-data-flow.md`).

### Where analysis and editing are implemented

| Feature | Upstream location | Behavior |
| --- | --- | --- |
| Motion detection | `src/analyze/motion.nim` | Frames go through `scale=<width>:-1,format=gray,gblur=sigma=<blur>`; motion is the fraction of pixels that differ from the previous frame (exact byte comparison, no per-pixel tolerance). The value is normalized to 16 bits (0–1) and yields one value per timebase frame (default 30 fps). Gaps between frames are filled by repeating the value. |
| Region selection | same (`rect`) | A ratio-based rectangle (x, y, w, h) is cropped before scaling, rounded to even values to respect chroma subsampling. There is no multi-region mask. |
| Audio detection | `src/analyze/audio.nim` | Audio is resampled to S16; the level is the peak absolute amplitude over each timebase-frame-sized chunk of samples, divided by 32767. Channel selection (`left`, etc.) and all-track selection are supported. The SIMD versions are only an optimization. |
| Decision | `src/edit.nim` | Keep if value ≥ threshold. Detections can be combined with `or` / `and` / `xor` / `not`. A file without an audio track is treated as silent. |
| Margin | `mutMargin` in `src/lib/editutil.nim` | Extends each kept run toward the keep side by the given number of frames before its start and after its end (negative values shrink). |
| Minimum durations | `smoothing` in the same file | Removes kept runs shorter than minclip, and turns removed runs shorter than mincut into kept ones; repeats until it converges. |
| Order | `src/conductor.nim` (about line 571) | `mutMargin` then `smoothing` |
| Rendering | `src/render/*`, `src/conductor.nim` | Timeline build and encoding; a large implementation covering video, audio, subtitles, transitions, etc. |

#### Defaults (31.11.0)

| Item | Default |
| --- | --- |
| Detection method | `audio` (threshold 0.04, all tracks, all channels) |
| `motion` | threshold 0.02, video stream 0, width 400, blur 9, whole frame |
| `--margin` | 0.2 s, 0.2 s |
| `--smooth` | mincut 0.2 s, minclip 0.1 s |
| Timebase | 30 by default; if the first input has video, its average frame rate (NTSC rates corrected to the 1000/1001 family) |
| Action for non-kept segments | `cut` |

Note: the v0.1.4 specification says defaults are set after verification on sample videos. The values above are upstream's defaults, not this tool's.

### Portability assessment (proposal)

- **Small to port**: `mutMargin`, `smoothing`, threshold decisions, and conversion from a boolean array to kept intervals. Pure logic with no library dependencies.
- **Needs a data-passing design for FFmpeg output**: motion detection (receive raw gray frames over a pipe and count differing pixels) and audio detection (receive S16 PCM over a pipe and take per-frame peaks). The computation is simple, but frame timing (`bestPts`, start-PTS correction, gap filling) must be matched.
- **Not ported (proposal)**: rendering, transitions, effects, subtitles, transcription, and exports (`src/render/`, `src/exports/`, `src/imports/`, `src/action.nim`, `src/transcribe.nim`, etc.). Rendering builds FFmpeg commands from the interval data (Issue #7).
- **Vendored and helper code**: `src/vendor/csort` (Unlicense), `src/vendor/libp2p` (MIT; its ed25519 is for upstream's cache), `src/lib/tinyre.nim`, `src/lib/sha.nim` (derived from nimcrypto, MIT). None are needed and none are ported.
- **Comparison assets**: `resources/` contains short test videos (`testsrc.mp4`, `multi-track.mov`, `mono.mp3`, ...) usable for Issue #4. Check their provenance and license before use (they live in an Unlicense repository, but the origin of each asset is unconfirmed).
- **4K / resolution limits**: the analysis sources (`motion.nim` etc.) have no resolution cap (`maxHeight` in `main.nim` is a yt-dlp download setting). The "official binary resolution limit" mentioned in the specification cannot be confirmed from this source; it presumably comes from the official binary or the distributed app's own assets. 4K will be measured after porting (Issue #16).

### License summary

| Target | License | Note |
| --- | --- | --- |
| Auto-Editor itself | Unlicense | No conditions on porting, modification, or redistribution. Record the origin in THIRD_PARTY_NOTICES. |
| `src/vendor/csort` | Unlicense (LICENSE checked) | Not ported |
| `src/vendor/libp2p` | MIT (Status Research & Development GmbH) | Not ported |
| `src/lib/tinyre.nim` | Author notice present (Chen Kai-Hung, Ward); license text not checked | Not ported |
| `src/lib/sha.nim` | MIT (derived from nimcrypto) | Not ported |
| Assets in `resources/` | Unconfirmed | Confirm origin and license before using them in comparison tests |
| Official app / web app's own assets | Separate proprietary license (per the README) | Outside the repository; not used |

This project's MIT license is compatible with Unlicense. For each ported file, record the upstream file path and base commit in `THIRD_PARTY_NOTICES.md`.

### Coexistence with the upstream repository layout (proposal, accepted by merge)

- Do not bring upstream into this repository (no submodule, no copy). Record the base tag and commit in `THIRD_PARTY_NOTICES.md` and clone separately only when needed for comparison.
- Reason: a Nim layout and an npm/TypeScript layout gain nothing from living together, it bloats the repository, and it raises the risk of unwanted files in the package. The ported code is expected to stay in the hundreds of lines.
- Preserving upstream history is unnecessary (porting is a per-file rewrite, and origin is traceable through per-file notes).
- Put a short note at the top of each ported TypeScript file: upstream file, base commit, and changes.

### Open items

- The license text of tinyre is unchecked because it is not ported.
- The final port scope is decided in Issue #3, and comparison of detection results in Issue #4.

## 日本語

Issue #2 の調査結果。事実は基準コミットのソースを読んで確認したもの。「提案」は未決定で、レビューで確定する。

### 基準

| 項目 | 内容 |
| --- | --- |
| 参照元 | https://github.com/WyattBlue/auto-editor |
| 基準タグ | `31.11.0`(2026-11-28) |
| 基準コミット | `5a4a5ee992eb45afaebbdc798ef7cfebd180c33f` |
| 調査時の upstream HEAD | `433d261da74caeefe5abee04a0f687e1edbabd00`(2026-11-29、タグより新しい) |
| ライセンス | リポジトリ本体は Unlicense(パブリックドメイン) |
| 実装言語 | Nim(`nim >= 2.2.2`)、約 3.4 万行 |

基準は未リリースの HEAD ではなくリリースタグに固定する。

### 重要な前提: Auto-Editor は FFmpeg の CLI ではなく libav に直接リンクしている

`src/av.nim`・`src/ffmpeg.nim` が libavformat / libavcodec / libavfilter / libswscale / libswresample を直接呼ぶ。つまり映像のデコード・scale・gray 変換・gblur、音声のデコード・S16 リサンプルはすべてプロセス内で行われる。

TypeScript(Node.js)から同じ処理を行うには、ネイティブバインディングを使うか、FFmpeg/ffprobe を子プロセスで起動して生データをパイプで受け取る必要がある。本プロジェクトは「FFmpeg/ffprobe は外部依存、CLI 子プロセス」の方針なので、後者を前提に設計する(`docs/adr/0001-port-scope-and-data-flow.md`)。

### 解析・編集の実装箇所

| 機能 | upstream の場所 | 内容 |
| --- | --- | --- |
| 動き検出 | `src/analyze/motion.nim` | 映像を `scale=<width>:-1,format=gray,gblur=sigma=<blur>` に通し、直前フレームとの「値が異なる画素の割合」を動き量とする。比較は完全一致(閾値なしの画素差)。出力は 0〜1 を 16bit 正規化した値で、タイムベース(既定 30fps)のフレームごとに 1 値。フレーム間隔が空くと同じ値を繰り返して埋める |
| 領域指定 | 同上(`rect`) | 比率指定の矩形(x, y, w, h)を、scale の前に crop する。クロマサブサンプリングに合わせて偶数へ丸める。複数領域マスクはない |
| 音声検出 | `src/analyze/audio.nim` | 音声を S16 にリサンプルし、タイムベース 1 フレーム分のサンプルごとの絶対値最大(ピーク)/ 32767 を音量とする。チャンネル指定(`left` 等)・全トラック指定に対応。SIMD 版は高速化のためだけで、結果は素朴実装と同じ |
| 判定 | `src/edit.nim` | 値 ≥ 閾値 なら保持。複数の検出は `or` / `and` / `xor` / `not` で合成。音声トラックがない場合は「無音」扱い(全フレーム false) |
| 余白 | `src/lib/editutil.nim` の `mutMargin` | 保持区間の開始前・終了後を、フレーム数だけ保持側に広げる(負値は縮める) |
| 最小区間 | 同 `smoothing` | 短い保持区間(minclip 未満)を除去し、短い除外区間(mincut 未満)を保持にする。収束するまで繰り返す |
| 適用順序 | `src/conductor.nim`(約 571 行) | `mutMargin` → `smoothing` の順 |
| 書き出し | `src/render/*`、`src/conductor.nim` | タイムライン生成→エンコード。映像(`video.nim`)・音声(`audio.nim`)・字幕・遷移などを含む大規模な実装 |

#### 既定値(31.11.0)

| 項目 | 既定値 |
| --- | --- |
| 検出方法 | `audio`(閾値 0.04、全トラック、全チャンネル) |
| `motion` | 閾値 0.02、映像ストリーム 0、width 400、blur 9、領域は全体 |
| 余白 `--margin` | 0.2 秒, 0.2 秒 |
| 平滑化 `--smooth` | mincut 0.2 秒, minclip 0.1 秒 |
| タイムベース | 既定 30。最初の入力の映像があれば、その平均フレームレートを採用(NTSC レートは 1000/1001 系に補正) |
| 非保持区間の動作 | `cut` |

注意: 仕様書(v0.1.4)の「既定値はサンプル動画の検証後に設定」は維持する。上の値は upstream の既定値であり、本ツールの既定値ではない。

### 移植しやすさの評価(提案)

- **移植が小さく済む**: `mutMargin`、`smoothing`、閾値判定、区間(boolean 配列)から保持区間への変換。純粋なロジックで、ライブラリ依存がない。
- **FFmpeg 出力の受け渡し設計が必要**: 動き検出(gray の生フレームをパイプで受け取り、画素差を数える)と音声検出(S16 の PCM をパイプで受け取り、フレーム単位のピークを取る)。計算自体は単純だが、フレーム時刻の扱い(`bestPts`、開始 PTS の補正、欠けたフレームの埋め方)を合わせる必要がある。
- **移植しない(提案)**: 書き出し・遷移・エフェクト・字幕・文字起こし・各種エクスポート(`src/render/`、`src/exports/`、`src/imports/`、`src/action.nim`、`src/transcribe.nim` など)。書き出しは区間情報から FFmpeg のコマンドを組み立てて行う(Issue #7)。
- **ベンダー・補助コード**: `src/vendor/csort`(Unlicense)、`src/vendor/libp2p`(MIT。ed25519 は upstream のキャッシュ用)、`src/lib/tinyre.nim`、`src/lib/sha.nim`(nimcrypto 由来、MIT)。いずれも本ツールでは不要で、移植しない。
- **比較用の資材**: `resources/` に試験用の短尺動画(`testsrc.mp4`、`multi-track.mov`、`mono.mp3` など)がある。Issue #4 の比較に使える。使用時はそのライセンスと由来を確認する(Unlicense 配下のリポジトリ内だが、素材ごとの出所は未確認)。
- **4K・解像度制限**: 解析側のソース(`motion.nim` ほか)には解像度の上限はない(`main.nim` の `maxHeight` は yt-dlp のダウンロード指定)。仕様書にある「公式バイナリの解像度制限」は、このソースからは確認できない。公式バイナリや配布アプリの独自アセットの条件によるものと思われる。4K の動作は移植後に実測する(Issue #16)。

### ライセンス整理

| 対象 | ライセンス | 備考 |
| --- | --- | --- |
| Auto-Editor 本体 | Unlicense | 移植・改変・再配布に条件なし。出所の記録は THIRD_PARTY_NOTICES に残す |
| `src/vendor/csort` | Unlicense(LICENSE 確認済み) | 移植しない |
| `src/vendor/libp2p` | MIT(Status Research & Development GmbH) | 移植しない |
| `src/lib/tinyre.nim` | 作者表記あり(Chen Kai-Hung, Ward)。ライセンス本文は未確認 | 移植しない |
| `src/lib/sha.nim` | MIT(nimcrypto 由来) | 移植しない |
| `resources/` の素材 | 未確認 | 比較試験で使う場合は出所とライセンスを確認する |
| 公式アプリ・Web アプリの独自アセット | 別の独自ライセンス(README より) | リポジトリ外。使わない |

本ツールの MIT と Unlicense は互換。移植したファイルごとに参照元ファイルパスと基準コミットを `THIRD_PARTY_NOTICES.md` へ追記する。

### 上流のリポジトリ構成との共存(提案・PR のマージで承認済み)

- 上流を本リポジトリに取り込まない(サブモジュールやコピーもしない)。基準タグ・コミットを `THIRD_PARTY_NOTICES.md` に記録し、比較用に必要なときだけ別ディレクトリへクローンする。
- 理由: Nim 構成と npm/TypeScript 構成を同居させる利点がなく、リポジトリが肥大化し、パッケージに不要物が混ざるリスクが増える。移植するコードは数百行規模にとどまる見込み。
- 履歴の保持は不要(移植はファイル単位の書き直しで、出所はファイルごとの表記で追える)。
- 移植した TypeScript ファイルの先頭に、参照元ファイル・基準コミット・変更点を短く書く。

### 残課題

- tinyre のライセンス本文は、移植しないため未確認。
- 実際の移植範囲の確定は Issue #3、検出結果の比較は Issue #4 で行う。
