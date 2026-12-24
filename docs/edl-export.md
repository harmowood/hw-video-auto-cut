# Video EDL export / 映像EDL出力

## English

Refs #45. `--dry-run --report edl` exports the final kept intervals as **video-only CMX 3600 cuts**. It does not encode or change media. The implementation is original TypeScript, not copied from Auto-Editor's exporter.

```sh
node dist/cli/index.js recording.mp4 --dry-run --motion-threshold 0.02 --audio-threshold 0.04 --report edl --no-cache
# For 30000/1001 or 60000/1001 footage, optionally add --drop-frame.
```

The CLI depends on #72, #71 and #68. JSON remains the default. EDL text alone goes to stdout; mode, report warnings and the video-only reminder go to stderr. Existing manual keep/cut corrections apply before export. All-removed reports cannot produce a usable cut list and fail with exit 1 and no stdout. An unsupported rate, invalid DF request, timecode overflow or unsafe metadata also fails without partial output. `--drop-frame` without `--report edl` is a usage error (exit 2). Shell redirection can save the text; choose a destination different from the input video.

Supported label rates are 24, 25, 30, 48, 50, 60, 24000/1001, 30000/1001 and 60000/1001. Non-drop counting is the default even at fractional rates: nominal 24/30/60-frame labels preserve **frame count**, not exact elapsed wall-clock seconds. DF is available only at 30000/1001, where it skips labels `;00`/`;01`, and at 60000/1001, where it skips `;00`–`;03`, at each minute except every tenth minute; it never drops picture frames. Examples at 30000/1001: frame 1800 is `00:01:00;02`, frame 17982 is `00:10:00;00`, frame 107892 is `01:00:00;00`. DF labels use a semicolon; NDF uses a colon. Reject rather than wrap source/record endpoints at 24 hours. At most 999 events are supported.

Source and record in/out use the existing half-open frame intervals. Record timing starts at zero and is continuous with no gaps; the API can set `recordStartFrame`. Source timecode also assumes frame zero, not embedded camera/reel timecode. `AX` is the default reel; the API accepts an ASCII reel of up to eight characters and a custom title. Clip-name and source-path comments assist manual relinking. Control characters and line breaks in metadata are rejected. Unicode names are retained as text but some editors may misread Unicode paths due to their encoding settings.

The exporter assumes that the editor interprets source media at the report's timebase. It **does not certify constant frame cadence** or normalize VFR. CMX 3600 predates rates above 30 fps, so check that your editor accepts 48/50/59.94/60 fps lists. Use matching CFR media/project settings; VFR, source timecode offsets, relinking and editor-specific rate interpretation need separate validation. EDL carries no explicit rational frame-rate field, so matching the editor project rate is essential. Only the `V` track and straight cuts are emitted: no audio events, fades, transitions, metadata preservation or media copying. Generate a separate JSON report if the audit/settings information is needed; it is not embedded in EDL.

Pure APIs are `edlTimecode`, `buildEdl` and `reportToEdl` in `src/export/edl.ts`. The report adapter checks schema version and derives record timing from authoritative source frames, ignoring derived seconds or editable record mappings. It does not load arbitrary JSON files or validate media identity for replay. Unit tests verify exact events, minute/tenth-minute/hour DF boundaries, inverse frame-count checks, limits and metadata rejection. Built-CLI checks use generated integer/NTSC-rate clips without altering sources. Import in Resolve/Premiere/Final Cut/Kdenlive has **not** been tested here. Such checks, audio-track EDL, OTIO, FCPXML and chapters remain #45 work.

## 日本語

Refs #45。`--dry-run --report edl` は、最終の保持区間を**映像のみのCMX 3600カット列**として出します。動画のエンコード・変更は行いません。Auto-Editorの出力実装をコピーせず、独自のTypeScriptで実装しました。

```sh
node dist/cli/index.js recording.mp4 --dry-run --motion-threshold 0.02 --audio-threshold 0.04 --report edl --no-cache
# 30000/1001・60000/1001 の素材では、任意で --drop-frame を追加できます。
```

CLIは #72・#71・#68 に依存します。既定は引き続きJSONです。標準出力はEDL本文のみで、モード・レポート警告・映像のみの注意は標準エラーです。手動の保持・除外も適用してから出力します。全除外は有効なカット列にできないため、終了1・標準出力なしとします。非対応レート、不正DF指定、時刻超過、不正メタデータも途中の出力をせず失敗します。`--report edl` なしの `--drop-frame` は引数エラー（終了2）です。リダイレクトで保存する場合、動画の入力と異なる保存先を使ってください。

対応レートは24・25・30・48・50・60・24000/1001・30000/1001・60000/1001です。分数レートでも既定はノンドロップで、24/30/60フレームのラベルは**フレーム数**を保ち、実際の経過秒とは一致しません。DFは30000/1001と60000/1001だけに対応し、10分ごとを除く各分で、前者は `;00`・`;01`、後者は `;00`〜`;03` のラベルを飛ばします。映像フレーム自体は捨てません。30000/1001では、1800フレームは `00:01:00;02`、17982は `00:10:00;00`、107892は `01:00:00;00` です。DFはセミコロン、NDFはコロンを使います。元・出力の終端が24時間に達したら、巻き戻さず拒否します。最大999イベントです。

元と出力のin/outは既存の半開フレーム区間を使います。出力側はゼロから隙間なく並べ、APIの `recordStartFrame` で開始点を変えられます。元の時刻もフレームゼロを仮定し、埋め込まれたカメラ・リール時刻は使いません。既定リールは `AX` で、APIは8文字以内のASCIIリール名・タイトル指定に対応します。クリップ名・元パスをコメントに記録し、再リンクを補助します。制御文字・改行は拒否します。日本語名は文字列として保持しますが、編集ソフトの文字コード設定によっては、パスが文字化けすることがあります。

編集ソフトがレポートと同じタイムベースで素材を解釈することを前提とし、**固定フレーム間隔の認定やVFRの正規化は行いません**。CMX 3600は30fpsを超えるレートより前の形式なので、48/50/59.94/60fpsのリストを編集ソフトが受け付けるか確認してください。一致するCFR素材・プロジェクト設定を使ってください。VFR、元タイムコードのオフセット、再リンク、ソフトごとのレート解釈は別途検証が必要です。EDLは有理数FPSを明示するフィールドを持たないため、プロジェクトのFPS一致が重要です。出力は `V` トラックの直線的なカットのみで、音声イベント・フェード・トランジション・メタデータ維持・素材コピーは含みません。設定や監査情報が必要なら、EDLとは別にJSONレポートを生成してください。

純粋なAPIは `src/export/edl.ts` の `edlTimecode`・`buildEdl`・`reportToEdl` です。レポート接続はスキーマ版を確認し、秒や編集済みの出力時刻を信用せず、元フレームから出力時刻を作ります。任意JSONファイルの読み込みや、再適用のメディア同一性検証は行いません。単体テストでイベント全文、分・10分・時間のDF境界、フレーム数への逆変換、制限・メタデータ拒否を確認します。ビルド済みCLIでは整数・NTSCレートの生成素材を使い、元動画を変えないことを確認します。Resolve/Premiere/Final Cut/Kdenliveへの読み込みは**未検証**です。読み込み確認、音声EDL、OTIO、FCPXML、チャプターは #45 に残ります。
