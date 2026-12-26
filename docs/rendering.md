# Safe rendering / 安全な書き出し

## English

Refs #7. `renderVideo(input, output, kept, options)` in `src/render/render.ts` produces H.264/yuv420p video and AAC audio in MP4. Supply the authoritative rational timebase, total video-frame extent and half-open kept intervals from detection. Output's parent directory must already exist. The CLI uses it through the [cut command](cutting.md).

Supported input is SDR yuv420p with a constant frame cadence. Every decoded video timestamp is checked against the supplied timebase (within 0.1 timebase frame); mismatched timing and VFR are rejected before encoding. This check tolerates timestamp rounding and is not a general VFR conversion policy. Known PQ/HLG transfer metadata and non-yuv420p pixels are rejected. HDR tone mapping, high-bit-depth and other pixel formats remain unsupported. Tests include integer and 30000/1001 frame rates and non-square sample aspect ratio.

The first video stream is used. If audio exists, the default selected track is 0; `audioStream` explicitly selects another track. Only that track is exported, and an absent explicit selection is an error. Audio starts are aligned to video by sample-precision trimming or silence padding; short audio is padded to cover kept intervals. Cut-boundary fades reuse the existing audio graph builder (default 10 ms, `fadeSeconds: 0` disables them). All-kept input is explicitly **re-encoded**, not copied, and the result sets `allKept: true`. All-removed input throws without creating a video. The caller must save its report before invoking rendering if a report must survive such a failure.

Rendering creates a private `.hwvac-*` directory beside the target, encodes inside it, checks H.264/AAC streams, dimensions, sample aspect ratio, constant frame cadence and exact kept-frame count, then fully decodes the temporary MP4 with error checking. The target is published by a hard link that fails if the name already exists, so another encoder's output is never overwritten. If the destination filesystem has no hard links (for example exFAT/FAT32 external drives), the name is first claimed by exclusively creating an empty file, and only that claim is replaced by a rename; an existing file still makes publication fail. A forced stop between those two steps can leave an empty output file. The fallback is covered by unit tests that simulate link errors; it has not been verified on a real exFAT drive. File and directory collisions are rejected, including an output that names the input. The source is never opened for writing, and its size, mtime and inode are rechecked before publication.

`signal` supports cancellation. An encoding abort waits for the FFmpeg process to close before deleting its private directory. Cancellation is also checked between stages and before publication; metadata probing and validation may finish before cancellation is observed. `finally` removes temporary files on normal failures and cancellation. Forced process termination, power loss, filesystem failures and adversarial directory replacement can defeat cleanup; this is not a sandbox against concurrent hostile filesystem changes. OS errors (permissions, disk full, missing binaries) propagate with their diagnostics. No source deletion or overwrite is attempted.

Tests use generated media for AV cuts, no audio, selected audio, delayed audio synchronization, all-kept/all-removed, existing output protection, concurrent publication, encoder startup failure, cancellation during encoding, HDR/VFR rejection, NTSC timing and pixel aspect preservation. Long-recording/4K/device validation (#16), additional audio tracks, discontinuous audio timestamps, metadata/subtitles/attachments, report persistence, free-space preflight and a user-facing error taxonomy remain pending. Existing CI covers Windows/Linux; macOS CI is disabled.

A recording may lack a few frames as long as the others sit on the timebase grid: up to three, or 1% of its length if that is more. OBS files often lack one or two just before the last frame. The previous frame is shown in their place, so frame numbers and audio stay aligned, and `filledFrames` reports how many were missing. Larger gaps are treated as VFR and refused.

Kept video and audio segments are joined separately. Joined video frames are renumbered on the timebase, and each audio segment gets the sample count of its place in the joined output, so rounding does not add up. Joining both together could pad the audio at a cut when video timestamps were rounded, as in MKV files with millisecond timestamps, and enough such cuts made the output fail validation. Tests cut generated MKV files 140 to 200 times at 30 and 30000/1001 fps, including audio that starts late or early, ends early, or comes with a missing video frame, and require picture and sound near the end to match (exact video frame, sound within 3 ms).

## 日本語

Refs #7。`src/render/render.ts` の `renderVideo(input, output, kept, options)` は、H.264/yuv420p 映像と AAC 音声の MP4 を生成します。検出結果の有理数タイムベース・映像の総フレーム数・半開の保持区間を渡します。出力先の親フォルダーは既存である必要があります。CLI では[カットのコマンド](cutting.md)から使います。

対応入力は、一定のフレーム間隔を持つ SDR yuv420p です。デコードしたすべての映像時刻を指定タイムベースと照合し（許容はタイムベースの 0.1 フレーム以内）、不一致と VFR をエンコード前に拒否します。時刻の丸めを許容する確認であり、一般的な VFR 変換方針ではありません。既知の PQ/HLG 伝達特性と yuv420p 以外の画素形式は拒否します。HDR のトーンマッピング、高ビット深度、他の画素形式は未対応です。整数 FPS、30000/1001、非正方形ピクセルのアスペクト比をテストしています。

最初の映像ストリームを使います。音声があれば既定でトラック 0 を選び、`audioStream` で他を指定できます。出力するのは選択した 1 トラックだけで、存在しない番号の明示指定はエラーです。開始時刻差はサンプル単位の切り詰め・無音追加で映像に合わせ、短い音声は保持区間を満たすまで無音で延長します。カット境界は既存の音声グラフ実装によるフェードを使います（既定 10 ms、`fadeSeconds: 0` で無効）。全保持もコピーせず明示的に**再エンコード**し、`allKept: true` を返します。全除外は動画を作らず例外にします。その場合もレポートを残すには、呼び出し側が書き出し前にレポートを保存する必要があります。

出力先の隣に非公開の `.hwvac-*` フォルダーを作ってエンコードし、H.264/AAC ストリーム、解像度、ピクセルのアスペクト比、一定のフレーム間隔、保持フレーム数の完全一致を確認した後、一時 MP4 全体をエラー検査付きでデコードします。最終名の公開には、既存名があれば失敗するハードリンクを使うため、他の処理の出力を上書きしません。出力先がハードリンク非対応(exFAT/FAT32 の外付けドライブなど)の場合は、空ファイルの排他的な作成で名前を確保し、その空ファイルだけを rename で置き換えます。既存ファイルがあれば、この場合も公開は失敗します。2つの操作の間で強制終了すると、空の出力ファイルが残ることがあります。この代替方式は、リンクの失敗を模した単体テストで確認しており、実際の exFAT ドライブでは未検証です。ファイル・フォルダーの衝突や、入力自身を出力にする指定を拒否します。入力を書き込みで開かず、公開前にサイズ・更新日時・inode を再確認します。

`signal` で中断できます。エンコード中の中断では FFmpeg の終了を待ってから一時フォルダーを削除します。段階間と公開前にも中断を確認しますが、メタデータ検査・出力検証は、完了まで中断が反映されない場合があります。通常の失敗・中断は `finally` で一時ファイルを削除します。強制終了・停電・ファイルシステム障害・悪意ある同時のフォルダー置換では後片付けができない場合があり、敵対的な同時変更に対するサンドボックスではありません。権限・容量不足・ツール不在などの OS エラーは診断付きで伝え、元動画の削除・上書きは行いません。

生成素材で、映像・音声のカット、音声なし、音声選択、遅延音声の同期、全保持・全除外、既存出力保護、同時公開、エンコーダー起動失敗、エンコード中の中断、HDR/VFR 拒否、NTSC・ピクセル比の維持を検証します。長尺・4K・実機検証(#16)、追加音声トラック、音声時刻の不連続、メタデータ・字幕・添付、レポート保存、空き容量の事前確認、利用者向けエラー分類は残作業です。既存 CI は Windows/Linux 対象で、macOS CI は無効です。

他のフレームがタイムベースの位置にそろっていれば、少数のフレームが抜けた録画も受け付けます(3フレームまで。長さの1%がそれより多ければ、1%まで)。OBS のファイルは、最後のフレームの直前が1〜2枚抜けていることがよくあります。抜けた位置には直前のフレームを表示し、フレーム番号と音声のずれを防ぎます。抜けた数は `filledFrames` で返します。それより多い場合は VFR として拒否します。

保持区間の映像と音声は別々に連結します。連結後の映像フレームはタイムベースに沿って番号を振り直し、音声の各区間は、連結後の位置から求めたサンプル数にそろえるため、丸めの誤差はたまりません。まとめて連結すると、時刻がミリ秒単位の MKV のように映像の時刻が丸められている場合、つなぎ目で音声に無音が足されることがあり、それが重なると出力の検証に失敗していました。テストでは、生成した MKV を 30fps と 30000/1001fps で140〜200か所カットし、音声の開始が遅い・早い場合、音声が途中で終わる場合、映像フレームが抜けている場合も含めて、終わり近くの映像と音が合うこと(映像はフレーム単位で一致、音は 3ms 以内)を確認します。

## Fast-forward / 早送り

Set `removedSpeed: 8` in the rendering API, or `--removed-speed 8` in the [cut command](cutting.md), to retain every eighth frame in otherwise removed ranges. An integer between 2 and 64 is supported. Each sped-up range retains its first frame. The output stays at the source frame rate. If no intervals are kept, the entire source is rendered at the selected speed. The result includes `outputFrames` and, in fast-forward mode, half-open source/output frame mappings in `speedSegments`. The selected audio track is sped up with chained `atempo` filters, which keep the pitch, and every part is padded or trimmed to the exact sample count of its place in the output. `muteRemoved: true` silences the sped-up parts, and `dropAudio: true` writes no audio track; the CLI sets the latter only after checking that every track is silent.

書き出しAPIの `removedSpeed: 8`、または[カットのコマンド](cutting.md)の `--removed-speed 8` で、除外予定区間を8フレームごとに残せます。指定は2〜64の整数です。各早送り区間の先頭フレームは保持し、出力FPSは元動画と同じです。保持区間が0件なら、動画全体を指定の速度で書き出します。結果の `outputFrames` と、早送り時の `speedSegments` で元・出力の半開フレーム区間を確認できます。選んだ音声トラックは、音の高さを保つ `atempo` フィルターを重ねて速くし、各区間を出力での位置から求めたサンプル数にそろえます。`muteRemoved: true` で早送りの区間を無音にし、`dropAudio: true` で音声トラックを書き出しません。CLIは、全トラックが無音だと確認した場合だけ後者を指定します。

## Hardware encoding / ハードウェアエンコード

API callers can set `hardwareEncoding: { encoder: 'h264_nvenc', bitrateKbps: 6000 }`. Choose an encoder supported by the local FFmpeg build, device and driver. Accepted names are `h264_nvenc`, `h264_videotoolbox`, `h264_qsv` and `h264_amf`. The bitrate is explicit and measured in kilobits per second. Encoding failure leaves the destination unpublished. The default encoder is libx264. Hardware output needs testing on the corresponding devices. Smart cutting remains open in #47.

APIでは `hardwareEncoding: { encoder: 'h264_nvenc', bitrateKbps: 6000 }` のように指定できます。`h264_nvenc`、`h264_videotoolbox`、`h264_qsv`、`h264_amf` のうち、FFmpegビルド・デバイス・ドライバーが対応するものを選び、ビットレートをkbpsで明示します。エンコードに失敗した場合は出力を公開しません。既定はlibx264です。ハードウェア出力は対応実機での確認が必要で、スマートカットは #47 に残ります。
