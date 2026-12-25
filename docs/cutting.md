# Cutting videos / 動画のカット

## English

Refs #6, #7. From a built checkout, run the command without `--dry-run` to analyze a recording and write the cut video:

```sh
node dist/cli/index.js recording.mkv --mode combined --motion-threshold 0.02 --audio-threshold 0.04 --margin-before 0.2s --margin-after 0.2s
node dist/cli/index.js ./recordings --recursive --motion-threshold 0.02 --audio-threshold 0.04 --output-dir ./edited
```

0.02/0.04 are examples, not calibrated defaults (#16). Check the planned cuts with [`--dry-run`](dry-run.md) first; with the same settings, cutting keeps the same frames.

- Output is `auto-cut/<name>.cut.mp4` beside the source, or the same relative path under `--output-dir`. The source and existing files are never changed: an existing output is reported as a failure. See [input-discovery.md](input-discovery.md).
- A folder is processed one video at a time, without subfolders unless `--recursive` is given. A failed video does not stop the rest.
- All analysis options of dry-run apply. `--keep`/`--cut` need a single file; `--report`, `--report-file` and `--drop-frame` need `--dry-run`.
- One audio track is written: track 0, or the one chosen with `--audio-stream`. When the source has more, all tracks are listed before the analysis (also in a dry-run), so that you can pick the one that holds only the voice:

  ```text
  [audio-tracks] 3 audio tracks found; only track 0 is used. Choose the track that holds only the voice with --audio-stream.
    * 0 "Track1": peak -1.2 dB, above the audio threshold 74.8% of the time
      1 "Track2": peak -6.0 dB, above the audio threshold 20.5% of the time
      2 "Track3": silent
  ```

  `*` marks the track in use. A track that is above the threshold for less of the time leaves more to cut, but hwvac does not judge which one is the voice. Tracks with the same sound are pointed out, and a separate warning appears when the track in use, or every track, never reaches the threshold. The values are measured in one extra pass over the file, in mono at 16 kHz, so they can differ slightly from the detection.
- Written paths go to stdout; progress, warnings and errors go to stderr. Exit status is 0 when every video was written, 1 for any failure, 2 for invalid arguments and 130 when interrupted.
- The first Ctrl+C stops encoding and removes unfinished files. During analysis it takes effect when the current analysis step ends. A second Ctrl+C ends the process at once and can leave a `.hwvac-*` folder.

Input must be SDR yuv420p with a constant frame rate; see [rendering.md](rendering.md). A few missing frames, common at the end of OBS recordings, are filled with the previous frame and reported. A variable-frame-rate source is refused only after its analysis has finished. If nothing would be kept, no video is written and the video counts as a failure; if everything would be kept, the whole video is re-encoded and a warning is shown.

### Fast-forward instead of cutting

`--removed-speed 8` keeps the removed parts and plays them 8 times faster (any integer from 2 to 64), so the flow of a silent work recording stays visible (#43):

```sh
node dist/cli/index.js work.mkv --mode motion --motion-threshold 0.02 --audio-threshold 0.04 --margin-before 0.5s --margin-after 0.5s --removed-speed 8
```

- Only silent videos are supported: no audio track, or tracks that are all silent, as OBS writes for unused ones. Silent tracks are left out of the output, with a note. A source with any sound is refused before the analysis; changing the speed of sound is remaining #43 work. Tracks are checked in mono at 16 kHz and 16 bits, so sound that cancels out in mono or is fainter than that counts as silence.
- Every Nth frame is shown and the frame rate stays the same. Parts shorter than N frames still show their first frame.
- If nothing would be kept, the whole video is fast-forwarded instead of being refused.
- `--dry-run` accepts the option too and reports the output times. It cannot be combined with `--report edl`.

### Limits

Hardware encoding exists only in the rendering API. Progress percentage, a free-space check and cutting from an edited report (#42) are not implemented. Tests use short generated clips. One 46-minute 30 fps gameplay recording was cut at 423 points on Windows with FFmpeg 9.1, with sound within 1 ms; other long recordings are not validated yet (#16).

## 日本語

Refs #6、#7。ビルドしたチェックアウトで、`--dry-run` を付けずに実行すると、録画を解析してカット済みの動画を書き出します。

```sh
node dist/cli/index.js recording.mkv --mode combined --motion-threshold 0.02 --audio-threshold 0.04 --margin-before 0.2s --margin-after 0.2s
node dist/cli/index.js ./recordings --recursive --motion-threshold 0.02 --audio-threshold 0.04 --output-dir ./edited
```

0.02/0.04 は例で、調整済みの既定値ではありません(#16)。先に [`--dry-run`](dry-run.md) で予定のカットを確認してください。同じ設定なら、同じフレームが残ります。

- 出力は、元動画の隣の `auto-cut/<名前>.cut.mp4`、または `--output-dir` の下の同じ相対パスです。元動画と既存のファイルは変更せず、出力が既にあれば失敗として報告します。[input-discovery.md](input-discovery.md) を参照してください。
- フォルダーは1本ずつ処理します。`--recursive` がなければサブフォルダーは対象外です。1本が失敗しても、残りを続けます。
- dry-run の解析オプションをすべて使えます。`--keep`・`--cut` は単一ファイルだけ、`--report`・`--report-file`・`--drop-frame` は `--dry-run` だけで使えます。
- 書き出す音声は1トラックです(既定はトラック0、`--audio-stream` で選択)。元動画に複数あれば、解析の前に全トラックを一覧で表示します(dry-run でも同じ)。声だけが入ったトラックを選ぶ目安にしてください。

  ```text
  [audio-tracks] 3 audio tracks found; only track 0 is used. Choose the track that holds only the voice with --audio-stream.
    * 0 "Track1": peak -1.2 dB, above the audio threshold 74.8% of the time
      1 "Track2": peak -6.0 dB, above the audio threshold 20.5% of the time
      2 "Track3": silent
  ```

  `*` は使用中のトラックです。各行に、名前、最大音量、音声の閾値を超えている時間の割合を示します。割合が小さいほど切れる部分は多くなりますが、どれが声かは hwvac では判定しません。中身が同じトラックはその旨を示し、使用中のトラックや全トラックが一度も閾値に届かない場合は、別の警告を出します。値は、ファイル全体をもう一度読み、16kHz のモノラルにして測るため、検出時の値と少し異なることがあります。
- 書き出したパスは標準出力、進行状況・警告・エラーは標準エラーに出します。終了コードは、すべて成功で0、失敗があれば1、引数不正で2、中断で130です。
- 1回目の Ctrl+C でエンコードを止め、未完成のファイルを削除します。解析中は、実行中の解析が終わった時点で止まります。2回目の Ctrl+C はすぐに終了し、`.hwvac-*` フォルダーが残ることがあります。

入力は、固定フレームレートの SDR yuv420p だけです([rendering.md](rendering.md) 参照)。OBS の録画の末尾によくある少数のフレーム抜けは、直前のフレームで埋めて、その数を表示します。可変フレームレートの動画を拒否するのは、解析が終わった後です。何も残らない場合は動画を書かずに失敗とし、すべて残る場合は警告を出して全体を再エンコードします。

### カットの代わりに早送りする

`--removed-speed 8` を付けると、除外する部分を消さずに8倍速で残します(2〜64の整数)。無音の作業録画で、作業の流れを残したまま短くできます(#43)。

```sh
node dist/cli/index.js work.mkv --mode motion --motion-threshold 0.02 --audio-threshold 0.04 --margin-before 0.5s --margin-after 0.5s --removed-speed 8
```

- 対応するのは無音の動画だけです。音声トラックがないもの、または全トラックが無音のもの(OBS で使っていないトラックなど)が対象です。無音のトラックは出力に入れず、その旨を表示します。少しでも音があれば、解析の前に拒否します。音声の速度変更は #43 の残作業です。音の有無は 16kHz・16ビットのモノラルで調べるため、モノラルにすると打ち消し合う音や、それより小さい音は無音とみなします。
- N フレームごとに1枚を表示し、フレームレートは変えません。N フレームより短い部分も、先頭の1枚は表示します。
- 何も残らない場合は、拒否せずに動画全体を早送りします。
- `--dry-run` でも使え、出力での時刻をレポートに出します。`--report edl` とは併用できません。

### 制限

ハードウェアエンコードは、書き出し API だけの機能です。進捗率の表示、空き容量の確認、編集したレポートからの書き出し(#42)は未実装です。テストは短い生成素材で行います。実際の録画では、46分・30fpsのゲーム録画1本を Windows・FFmpeg 9.1 で423か所カットし、音のずれが 1ms 以内であることを確認しました。ほかの長い録画は未検証です(#16)。
