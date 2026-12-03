# Detection modes / 検出モード

## English

Refs #5. `src/detection/media.ts` exposes `detectMedia(file, options)` for local analysis without writing a video. `src/detection/detect.ts` exposes the mode decision separately from external tools. The single-file dry-run CLI consumes these results and produces native reports (#8); folder/batch CLI orchestration (#6) and rendering (#7) remain separate work.

Supply `mode`, `motionThreshold`, and `audioThreshold` explicitly. Thresholds are Unorm16 integers, parsed with `parseThreshold`. Defaults for real recordings are not yet established (#4, #16). Optional margins and minimum cut/clip lengths are integer timebase frames and default to zero. Margin is applied after combining masks, then smoothing. Results contain requested/effective mode, audio state, resolved decision settings, warnings, mask, frame count, and half-open kept intervals. The media wrapper also returns stream information, selected audio index, crop, and rational timebase for report consumers.

| Mode | Behavior |
| --- | --- |
| `motion` | Analyze video only; do not decode audio. |
| `audio` | Analyze the selected audio track only; reject missing or entirely silent audio. |
| `combined` | Keep motion OR audio; warn and use motion when no audio exists. |
| `auto` | Inspect the selected audio track: absent or silent selects motion, otherwise combined. The effective mode is always returned. |

Silence means every decoded Unorm16 peak is exactly zero, independent of the decision threshold. Quiet nonzero audio selects combined in auto mode even if it never meets the threshold. Empty/invalid analysis or decoder failures raise errors, rather than falling back. Silent audio contributes no kept frames even at threshold zero. Non-silent audio above the threshold in every frame produces `continuous-audio` in combined mode: it warns that BGM may prevent cuts, but does not identify music. The continuous-audio warning is emitted only in combined mode, including auto selecting combined; audio mode intentionally emits no BGM warning. Near-silence/noise-floor handling remains a real-recording validation topic (#16). Other warning codes are `audio-missing` and `audio-silent`.

Audio inspection decodes the entire selected track once; it is not a cheap metadata-only check. Audio mode skips pixel analysis but ffprobe still decodes video frame timestamps to determine its timebase extent; motion mode skips audio decoding. This wrapper caches raw motion/audio levels by default. Set `cache: { enabled: false }` to bypass both reads and writes; `directory` and `maxBytes` override storage settings. Decision thresholds, margins and smoothing are excluded from cache keys. Keys include input identity, algorithm version, decoder version/build and executable path, timebase, stream index, crop/width/blur or sample rate/channels/alignment offset. Metadata probing still runs on hits; audio-only mode still probes video timestamps. Peak aggregation adds a linear scan over the audio levels. Performance on long real recordings remains unmeasured (#16).

`audioStream` is an index among audio tracks, default 0. An explicitly requested missing index is an error, including in motion mode. Only that track contributes to decisions; selection of output audio tracks and their synchronization are rendering work (#7). Audio/video start offsets are aligned to the nearest audio sample by trimming earlier audio or padding later audio with silence before peak aggregation. The media wrapper derives `frameCount` from decoded video timestamps (the same rounded timebase indexes used by motion analysis), not container duration or encoded frame count. Audio is truncated or false-padded to this extent before silence classification, OR, margin, and smoothing, so audio tails cannot extend kept intervals or bleed into the video through a margin. The standalone detector retains its longest-mask behavior when `videoFrameCount` is omitted. No preservation/synchronization of multiple output tracks is claimed. Audio-only files remain unsupported: every mode requires a video stream. Cache keys include `audioStream` and `offsetSeconds`.

The media wrapper supports rectangular motion regions via the existing crop implementation. Generated-fixture integration tests cover the four mode behaviors, no/silent audio, independent audio/motion activity, explicit track selection, continuous audio warnings, cropping, start-offset alignment, and byte-for-byte source preservation. Windows runs in the existing CI matrix; macOS CI is currently disabled by the maintainer. Real-device and long-recording validation remain #16.

The FFmpeg 6.1 [adelay implementation](https://github.com/FFmpeg/FFmpeg/blob/n6.1/libavfilter/af_adelay.c) accepts the uppercase `S` suffix as samples and provides `all=1`. This was confirmed from the 6.1 source; runtime integration was verified on 7.1.5, not a 6.1 binary.

## 日本語

Refs #5。`src/detection/media.ts` の `detectMedia(file, options)` は、動画を書き出さずローカルで解析します。`src/detection/detect.ts` は、外部ツールと独立したモード判定です。単一ファイルの dry-run CLI はこの結果を使って JSON レポートを返します(#8)。フォルダー・一括 CLI(#6)と書き出し(#7)は別作業です。

`mode`、`motionThreshold`、`audioThreshold` を明示します。閾値は `parseThreshold` で変換する Unorm16 整数です。実録画向けの既定値は未決定です(#4、#16)。任意の余白・最小カット長・最小保持長は、タイムベースの整数フレーム数で、既定はゼロです。マスク結合後に余白、次に平滑化を適用します。結果は、指定・実際のモード、音声状態、解決後の判定設定、警告、マスク、フレーム数、半開の保持区間を含みます。メディア用の関数は、レポート向けにストリーム情報・選択音声番号・クロップ・有理数のタイムベースも返します。

| モード | 挙動 |
| --- | --- |
| `motion` | 映像のみ解析。音声をデコードしません。 |
| `audio` | 選択した音声のみ解析。音声なし・全編無音はエラーにします。 |
| `combined` | 動き OR 音声を保持。音声なしは警告付きで motion にします。 |
| `auto` | 選択音声を検査し、音声なし・無音なら motion、それ以外は combined。実際のモードを必ず返します。 |

無音は、デコードした Unorm16 のピークがすべて厳密にゼロの状態で、判定閾値とは独立です。小さくてもゼロでない音声は、閾値に達しなくても auto で combined を選びます。解析が空・不正、またはデコード失敗なら、フォールバックせずエラーにします。無音の音声は、閾値ゼロでも保持フレームを増やしません。無音でない音声が全フレームで閾値以上なら、combined で `continuous-audio` を返します。BGM によってカットされない可能性を警告するもので、音楽を識別するものではありません。連続音声の警告は、auto が選ぶ場合も含め combined だけが返し、audio モードでは BGM の警告を返しません。ノイズを含む実質無音の扱いは、実録画の検証(#16)で見直す対象です。他の警告コードは `audio-missing`、`audio-silent` です。

音声検査は、選択したトラック全体を 1 回デコードします。メタデータだけで済む安価な確認ではありません。audio モードは画素解析を省きますが、映像の時間軸の長さを確定するため ffprobe で映像フレームの時刻をデコードします。motion モードは音声デコードを省きます。この関数は既定で動き・音声の生レベルをキャッシュします。`cache: { enabled: false }` で読み書きを省き、`directory` と `maxBytes` で保存先と上限を指定できます。閾値・余白・平滑化はキーに含めません。入力の識別情報、アルゴリズム版、デコーダー版・ビルド・実行パス、タイムベース、ストリーム番号、クロップ・幅・blur またはサンプルレート・チャンネル数・開始時刻差をキーにします。ヒット時もメタデータ検査は行い、audio モードでは映像時刻の検査も行います。ピークの集計は音声レベル数に比例する走査です。長尺の実録画での性能は未測定です(#16)。

`audioStream` は音声トラック内の番号で、既定は 0 です。存在しない番号の明示指定は、motion でもエラーです。判定にはそのトラックだけを使います。出力音声の選択・同期は書き出し(#7)の作業です。音声・映像の開始時刻の差は、早い音声の切り詰め、または遅い音声の前への無音追加で、ピーク集計前に最も近い音声サンプル単位で整列します。メディア用の関数は、コンテナの長さや圧縮フレーム数ではなく、デコードした映像時刻を動き解析と同じタイムベース番号へ丸めて `frameCount` を求めます。無音判定・OR・余白・平滑化の前に、音声をこの長さへ切り詰め、短ければ false で埋めます。音声の末尾で保持区間が映像を超えたり、余白が映像内へ入り込んだりしません。単体の判定関数は `videoFrameCount` を省略すると従来の最長マスク規則を保ちます。複数の出力音声の保持・同期を実装済みとはしていません。すべてのモードで映像が必要で、音声のみの入力は対象外です。キャッシュキーに `audioStream` と `offsetSeconds` を含めています。

メディア用の関数は、既存のクロップ実装による矩形の動き検出領域に対応します。生成素材の結合テストで、4 モード、音声なし・無音、独立した動きと音声、トラック指定、連続音声の警告、クロップ、開始時刻ずれの整列、入力ファイルのバイト単位の不変を確認します。Windows は既存 CI の対象です。macOS CI はメンテナー判断で現在無効です。実機と長尺の検証は #16 に残ります。

FFmpeg 6.1 の [adelay 実装](https://github.com/FFmpeg/FFmpeg/blob/n6.1/libavfilter/af_adelay.c) は、大文字 `S` のサンプル単位指定と `all=1` に対応しています。6.1 のソースで確認したもので、実行時の結合検証は 7.1.5 で行い、6.1 バイナリでは未検証です。
