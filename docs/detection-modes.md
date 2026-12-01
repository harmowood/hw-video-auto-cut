# Detection modes / 検出モード

## English

Refs #5. `src/detection/media.ts` exposes `detectMedia(file, options)` for local analysis without writing a video. `src/detection/detect.ts` exposes the mode decision separately from external tools. CLI wiring (#6), JSON report wiring (#8; PR #66), and rendering (#7) remain separate work.

Supply `mode`, `motionThreshold`, and `audioThreshold` explicitly. Thresholds are Unorm16 integers, parsed with `parseThreshold`. Defaults for real recordings are not yet established (#4, #16). Optional margins and minimum cut/clip lengths are integer timebase frames and default to zero. Margin is applied after combining masks, then smoothing. Results contain requested/effective mode, audio state, resolved decision settings, warnings, mask, and half-open kept intervals. The media wrapper also returns stream information, selected audio index, crop, and rational timebase for report consumers.

| Mode | Behavior |
| --- | --- |
| `motion` | Analyze video only; do not decode audio. |
| `audio` | Analyze the selected audio track only; reject missing or entirely silent audio. |
| `combined` | Keep motion OR audio; warn and use motion when no audio exists. |
| `auto` | Inspect the selected audio track: absent or silent selects motion, otherwise combined. The effective mode is always returned. |

Silence means every decoded Unorm16 peak is exactly zero, independent of the decision threshold. Quiet nonzero audio selects combined in auto mode even if it never meets the threshold. Empty/invalid analysis or decoder failures raise errors, rather than falling back. Silent audio contributes no kept frames even at threshold zero. Non-silent audio above the threshold in every frame produces `continuous-audio` in combined mode: it warns that BGM may prevent cuts, but does not identify music. Other warning codes are `audio-missing` and `audio-silent`.

Audio inspection decodes the entire selected track once; it is not a cheap metadata-only check. Motion decoding is skipped in audio mode; audio decoding is skipped in motion mode. This wrapper does not yet use the level cache. Peak aggregation adds a linear scan over the audio levels. Performance on long real recordings remains unmeasured (#16).

`audioStream` is an index among audio tracks, default 0. An explicitly requested missing index is an error, including in motion mode. Only that track contributes to decisions; selection of output audio tracks and their synchronization are rendering work (#7). Audio/video start offsets are aligned to the nearest audio sample by trimming earlier audio or padding later audio with silence before peak aggregation. Masks combine using the existing longest-length/false-padding rule; encoded audio padding can extend the decision timeline beyond video frames. Rendering must reconcile stream durations before export. No preservation/synchronization of multiple output tracks is claimed.

The media wrapper supports rectangular motion regions via the existing crop implementation. Generated-fixture integration tests cover the four mode behaviors, no/silent audio, independent audio/motion activity, explicit track selection, continuous audio warnings, cropping, start-offset alignment, and byte-for-byte source preservation. Windows runs in the existing CI matrix; macOS CI is currently disabled by the maintainer. Real-device and long-recording validation remain #16.

## 日本語

Refs #5。`src/detection/media.ts` の `detectMedia(file, options)` は、動画を書き出さずローカルで解析します。`src/detection/detect.ts` は、外部ツールと独立したモード判定です。CLI 接続(#6)、JSON レポート接続(#8、PR #66)、書き出し(#7)は別作業として残ります。

`mode`、`motionThreshold`、`audioThreshold` を明示します。閾値は `parseThreshold` で変換する Unorm16 整数です。実録画向けの既定値は未決定です(#4、#16)。任意の余白・最小カット長・最小保持長は、タイムベースの整数フレーム数で、既定はゼロです。マスク結合後に余白、次に平滑化を適用します。結果は、指定・実際のモード、音声状態、解決後の判定設定、警告、マスク、半開の保持区間を含みます。メディア用の関数は、レポート向けにストリーム情報・選択音声番号・クロップ・有理数のタイムベースも返します。

| モード | 挙動 |
| --- | --- |
| `motion` | 映像のみ解析。音声をデコードしません。 |
| `audio` | 選択した音声のみ解析。音声なし・全編無音はエラーにします。 |
| `combined` | 動き OR 音声を保持。音声なしは警告付きで motion にします。 |
| `auto` | 選択音声を検査し、音声なし・無音なら motion、それ以外は combined。実際のモードを必ず返します。 |

無音は、デコードした Unorm16 のピークがすべて厳密にゼロの状態で、判定閾値とは独立です。小さくてもゼロでない音声は、閾値に達しなくても auto で combined を選びます。解析が空・不正、またはデコード失敗なら、フォールバックせずエラーにします。無音の音声は、閾値ゼロでも保持フレームを増やしません。無音でない音声が全フレームで閾値以上なら、combined で `continuous-audio` を返します。BGM によってカットされない可能性を警告するもので、音楽を識別するものではありません。他の警告コードは `audio-missing`、`audio-silent` です。

音声検査は、選択したトラック全体を 1 回デコードします。メタデータだけで済む安価な確認ではありません。audio モードは映像デコードを、motion モードは音声デコードを省きます。この関数はレベルキャッシュにまだ接続していません。ピークの集計は音声レベル数に比例する走査です。長尺の実録画での性能は未測定です(#16)。

`audioStream` は音声トラック内の番号で、既定は 0 です。存在しない番号の明示指定は、motion でもエラーです。判定にはそのトラックだけを使います。出力音声の選択・同期は書き出し(#7)の作業です。音声・映像の開始時刻の差は、早い音声の切り詰め、または遅い音声の前への無音追加で、ピーク集計前に最も近い音声サンプル単位で整列します。マスク結合は、既存の「長い方に合わせ、短い方は false で埋める」規則です。圧縮音声の末尾のパディングで、判定の時間軸が映像より長くなる場合があります。書き出し時にはストリーム長の調整が必要です。複数の出力音声の保持・同期を実装済みとはしていません。

メディア用の関数は、既存のクロップ実装による矩形の動き検出領域に対応します。生成素材の結合テストで、4 モード、音声なし・無音、独立した動きと音声、トラック指定、連続音声の警告、クロップ、開始時刻ずれの整列、入力ファイルのバイト単位の不変を確認します。Windows は既存 CI の対象です。macOS CI はメンテナー判断で現在無効です。実機と長尺の検証は #16 に残ります。
