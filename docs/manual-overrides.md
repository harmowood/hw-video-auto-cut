# Manual keep/cut ranges / 手動の保持・除外範囲

## English

Refs #42. The single-file dry-run CLI accepts repeated `--keep start-end` and `--cut start-end` options. Example for a four-second clip:

```sh
node dist/cli/index.js recording.mp4 --dry-run --mode motion --motion-threshold 0.02 --audio-threshold 0.04 --keep 1-2 --keep 90f-91f --cut 0-0.5 --no-cache
```

Values are **absolute source times**, not positions in the cut output. Endpoints accept seconds (`1.5` or `1.5s`), milliseconds (`1500ms`), integer frames (`45f`), `MM:SS` or `HH:MM:SS` (fractional seconds allowed). `12:30-13:10` means 750 to 790 seconds. For three-field clocks, minutes and seconds must be below 60; two-field minutes may exceed 59. Times must be nonnegative and finite. They use existing ADR 0001 rounding: seconds quantize to milliseconds, then to timebase frames with half-away-from-zero rounding. Fractions of a frame are not accepted as `f` values.

All intervals are half-open `[start, end)`. A range must remain nonempty after rounding and fit completely inside the detected video-frame extent; mistakes are rejected instead of silently clipped. `0-4` covers all of a four-second 30 fps clip. Frame/second endpoints can be mixed. Repeated or overlapping ranges of the same action are unioned. A keep and cut that overlap **after frame rounding** are rejected, regardless of argument order; adjacent end/start boundaries are allowed. There is no hidden precedence between contradictory manual instructions.

Manual actions run **after automatic threshold/OR, margin and smoothing**, and those steps are not rerun. Thus a manually kept one-frame scene survives a long `--min-clip`, and a manually cut region is not restored by margin. Automatic decisions outside manual ranges are unchanged. Audio-only silence protection, input validation and decoder failures still take precedence: manual ranges do not bypass an analysis error.

The pure API in `src/core/manual.ts` separates `parseManualRange`, `resolveManualRanges` and `applyManualOverrides`. It returns a new mask without mutating the automatic mask or caller ranges. Dry-run rebuilds the report's kept/removed intervals, summary/status and source-to-output mapping from that final mask. Resolved manual frame intervals are JSON-encoded strings in `settings.manual_keep_frames` and `settings.manual_cut_frames` to fit the existing scalar settings schema; `manual_override_order` records the policy. The warning `manual-overrides-applied` signals their use.

Malformed syntax is a usage error (exit 2) before media access. Bounds/rounded-conflict failures are execution errors (exit 1), discovered after analysis resolves the video extent. No successful report is printed on failure. Successful manual all-removed/all-kept reports exit 0 and carry the usual report status/warnings. The command still writes no media.

This PR depends on dry-run PR #71 (which depends on #68). It does not implement `hwvac apply report.json`, report parsing/schema/source identity validation for re-export, or export CLI integration (#70). Those remain #42 work; edited report replay is not supported yet. Generated-media integration tests and the built-CLI smoke cover post-smoothing one-frame retention, complete cuts, conflicts, and unchanged source bytes; unit tests cover clocks, units, NTSC/ADR rounding, unions, bounds and immutability.

## 日本語

Refs #42。単一ファイルのdry-run CLIで `--keep 開始-終了` と `--cut 開始-終了` を複数回指定できます。4秒の動画の例です。

```sh
node dist/cli/index.js recording.mp4 --dry-run --mode motion --motion-threshold 0.02 --audio-threshold 0.04 --keep 1-2 --keep 90f-91f --cut 0-0.5 --no-cache
```

指定は**元動画上の絶対時刻**で、カット後の位置ではありません。秒（`1.5`・`1.5s`）、ミリ秒（`1500ms`）、整数フレーム（`45f`）、`MM:SS`・`HH:MM:SS`（小数秒可）に対応します。`12:30-13:10` は750〜790秒です。3項の時刻では分・秒が60未満、2項では分は59を超えても構いません。非負・有限の時刻だけを受け付けます。既存のADR 0001に従い、秒をミリ秒に丸め、その後タイムベースのフレームへ四捨五入（ちょうど半分はゼロから遠い側）します。`f` の小数指定は受け付けません。

すべて半開区間 `[開始, 終了)` です。丸めた後も正の長さが必要で、検出した映像フレーム範囲内に完全に収まる必要があります。範囲外は黙って切り詰めず拒否します。4秒・30fpsなら `0-4` が全体です。秒とフレームの端点を混在できます。同じ操作の重複・重なりは和集合とし、保持と除外が**フレームへの丸め後に重なる**場合は、引数順に関係なくエラーにします。終端と開始点が接するだけなら許可します。矛盾した手動指示に隠れた優先順位は設けません。

手動指定は**自動の閾値・OR・余白・平滑化の後**に適用し、それらを再適用しません。長い `--min-clip` があっても手動の1フレーム保持が残り、手動除外が余白で復活しません。範囲外は元の自動判定を保ちます。audioモードの無音保護、入力検証、デコード失敗は引き続き有効で、手動指定で解析エラーを回避はしません。

`src/core/manual.ts` の純粋なAPIは、`parseManualRange`・`resolveManualRanges`・`applyManualOverrides` を分離しています。自動マスク・指定区間を変更せず、新しいマスクを返します。dry-runは最終マスクから、保持・除外、集計・状態、元と出力の時刻対応を再構築します。解決した手動フレーム区間は、既存のスカラー設定スキーマに合わせ、`settings.manual_keep_frames`・`settings.manual_cut_frames` にJSON文字列として記録します。`manual_override_order` に適用方針、警告 `manual-overrides-applied` に使用を示します。

構文不正はメディアに触る前の引数エラー（終了2）です。範囲外・丸め後の衝突は、解析して映像長を解決した後の実行エラー（終了1）です。失敗時は成功レポートを出しません。手動で全除外・全保持にした場合も、成功レポートは終了0で状態・警告を返します。動画ファイルは引き続き作りません。

本PRはdry-runの #71（さらに #68）に依存します。`hwvac apply report.json`、再出力用のレポート解釈・スキーマ・入力同一性検証、書き出しCLI接続(#70)は未実装で、#42の残作業です。レポートの編集だけで再出力できる段階ではありません。生成素材の結合テストとビルド済みCLIで、平滑化後の1フレーム保持・全除外・衝突・入力バイト不変を確認し、単体で時刻・単位・NTSC/ADR丸め・和集合・境界・入力不変を検証します。
