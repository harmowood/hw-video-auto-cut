# Audio analysis band filters / 音声解析の帯域フィルター

## English

Refs #46. Optional `--audio-highpass <Hz>` and `--audio-lowpass <Hz>` preprocess the selected audio track **for level detection only**. Neither modifies source media nor changes the exported soundtrack. These are ordinary two-pole FFmpeg highpass/lowpass filters, not voice/BGM recognition or an AI model.

```sh
node dist/cli/index.js recording.mp4 --dry-run --mode audio --motion-threshold 0.02 --audio-threshold 0.04 --audio-highpass 300 --audio-lowpass 3000 --no-cache
```

300/3000 Hz and the thresholds above are examples, not calibrated recommendations. A highpass attenuates lower-frequency components; a lowpass attenuates higher-frequency components. Actual speech, background noise and music overlap, so important content can also be attenuated. The default is **no band filtering**, preserving the existing unfiltered compatibility path. Source output media is never rewritten by analysis.

CLI values must be finite and greater than zero. After probing, each cutoff must be strictly below half the selected track's sample rate (Nyquist); if both are specified, highpass must be below lowpass. The source sample rate is preserved. Missing selected audio is an error when a band filter is configured. On motion-only mode the filters are not used; omit them. Default auto still uses exact-zero silence classification, so a quiet residual can select combined even if it is below the threshold.

APIs: `audioLevels` accepts `highpassHz`/`lowpassHz`; `detectMedia` and dry-run requests accept `audioHighpassHz`/`audioLowpassHz`. `audioAnalysisFilters` is the tool-free validator/builder. The FFmpeg chain applies highpass then lowpass before existing audio-start trimming/padding, then PCM peaks are aggregated as before. Filters can cause transients/ringing near changes, and their level values are intentionally different from the unfiltered reference. No signal thresholds are chosen automatically.

Resolved cutoffs are recorded as `settings.audioHighpassHz` and `settings.audioLowpassHz` in native JSON reports (null when absent). Audio cache keys include both cutoffs; changing them recomputes audio while retaining an otherwise unchanged motion cache. Changing only decision thresholds still reuses raw levels. `--no-cache` bypasses cache reads/writes. Opt-in differences are recorded in `THIRD_PARTY_NOTICES.md`; no new dependency or copied implementation was added.

Validation uses rights-free generated PCM tones at 50 Hz, 1 kHz and 8 kHz: steady-state low/high levels attenuate below 20% of raw levels with a 300–3000 Hz example band, while the mid-band level remains above 70%. These are test conditions, not a claim about speech/noise separation. Tests also cover invalid/Nyquist/reversed cutoffs, audio-cache invalidation, delayed-audio alignment, report parameters, decision changes and source-byte preservation. Existing unfiltered analysis/golden tests remain in the suite; opt-in live Auto-Editor comparison is not run by default. Local FFmpeg 7.1.5 was used; Windows/Linux run in PR CI and macOS CI remains disabled.

This PR is based on dry-run #71 (which depends on #68), independently of manual/EDL PRs #72/#73. Noise-floor statistics, automatic threshold proposals, BGM-specific logic and real-recording evaluation (#16) remain #46 work. VAD/model features are out of scope under the repository policy.

## 日本語

Refs #46。任意の `--audio-highpass <Hz>`・`--audio-lowpass <Hz>` で、選択音声を**レベル判定用だけに**前処理します。元動画を変更せず、書き出す音声にも適用しません。通常のFFmpegの2極highpass/lowpassで、声・BGMの識別やAIモデルではありません。

```sh
node dist/cli/index.js recording.mp4 --dry-run --mode audio --motion-threshold 0.02 --audio-threshold 0.04 --audio-highpass 300 --audio-lowpass 3000 --no-cache
```

300/3000Hzと閾値は例で、調整済みの推奨値ではありません。highpassは低周波、lowpassは高周波の成分を減衰します。声・環境音・音楽の帯域は重なるため、重要な内容も減衰し得ます。既定は**帯域フィルターなし**で、従来の非フィルター互換経路を維持します。解析で元動画を書き換えません。

CLIの値は有限・正数が必要です。検査後、各カットオフは選択トラックのサンプルレートの半分（ナイキスト周波数）未満、両方指定時はhighpassがlowpass未満でなければ拒否します。元のサンプルレートは維持します。フィルター指定時に選択音声がない場合はエラーです。motionだけのモードでは使わないため、省略してください。autoの無音判定は引き続き厳密なゼロなので、小さな残留音も閾値未満であってもcombined選択につながります。

APIは、`audioLevels` の `highpassHz`・`lowpassHz`、`detectMedia`・dry-runの `audioHighpassHz`・`audioLowpassHz` です。`audioAnalysisFilters` は外部ツール不要の検証・組み立て処理です。FFmpegでhighpass→lowpass→既存の音声開始時刻の切り詰め・無音追加を行い、従来どおりPCMピークを集計します。変化の近くでは過渡応答・リンギングがあり得て、フィルターありのレベルは意図的に非フィルターの基準と異なります。閾値を自動で決定する機能ではありません。

JSONレポートの `settings.audioHighpassHz`・`settings.audioLowpassHz` に指定値（未指定はnull）を記録します。音声キャッシュキーに両値を含め、変更時は音声を再計算し、条件が同じ動きキャッシュは再利用します。判定閾値だけの変更はレベルを再利用します。`--no-cache` で読み書きを止められます。任意の差異を `THIRD_PARTY_NOTICES.md` に記録し、新しい依存・実装コピーは追加していません。

権利問題のない50Hz・1kHz・8kHzのPCM生成音で、300〜3000Hzの例では定常状態の低・高域が元の20%未満に減衰し、中間帯域が70%以上残ることを検証します。試験条件であり、声とノイズの分離性能を保証しません。不正・ナイキスト・逆順の指定、音声キャッシュ無効化、遅延音声の整列、レポート条件、判定の変化、入力バイト不変も確認します。既存の非フィルター解析・基準データのテストは維持し、任意のAuto-Editor実行比較は既定では行いません。ローカルはFFmpeg 7.1.5、Windows/LinuxはPR CI対象、macOS CIは無効です。

本PRはdry-run #71（さらに #68）を基準とし、手動指定・EDLの #72/#73 から独立しています。ノイズフロア統計、自動閾値提案、BGM専用の判定、実録音評価(#16)は #46 に残ります。VAD・モデル機能はリポジトリ方針で対象外です。
