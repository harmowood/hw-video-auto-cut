# Input discovery and output planning / 入力探索と出力計画

## English

Refs #6. `discoverInputs(input, options)` in `src/input/discover.ts` returns `jobs` (`input`, `output`, absolute paths) and `failures` (`path`, stable `code`, `message`). It reads filesystem metadata only: it does not create output directories, modify source files, decode media, or write videos. The caller must retain failures, continue valid jobs and return a nonzero exit status for a partially failed batch.

- One regular file or directory argument is accepted. Directory discovery defaults to immediate children; `recursive: true` includes descendants. Candidates are selected case-insensitively by `.mp4`, `.mkv`, `.mov`, `.webm`. This is **not stream validation**: ffprobe must still validate candidates before processing.
- Default output root is `auto-cut` under the input directory (or beside a single file). `outputDirectory` resolves against the process working directory. Relative subdirectories are preserved, with each output named `<stem>.cut.mp4`.
- Exclude the output tree, nested `auto-cut` directories, generated `*.cut.mp4`, `.hwvac-*`, and names containing `.tmp` followed by a dot or end of name. These are reserved generated/temporary naming conventions. An explicitly supplied generated or unsupported file returns an `unsupported` failure; unrelated directory entries are ignored.
- Do not follow file/directory symlinks or Windows junctions during discovery; an explicit symlink input is rejected. Hard-linked input duplicates are detected by filesystem device/inode identity. Discovery order is deterministic and the first hard link is retained.
- Reject existing output files, directories and links. Reject **all** inputs targeting the same planned output (including different source extensions). Planned output names are conservatively case-folded on every platform, which may reject otherwise legal case-distinct Linux filenames to keep plans portable.
- Resolve existing output ancestors, so symlink aliases cannot hide output collisions or escape the configured output root. Output roots may themselves be symlink aliases; the canonical root is used. Reject an output root equal to or above the source directory, and an existing non-directory root.
- Failures for individual entries do not discard other valid jobs. Codes: `input`, `unsupported`, `discovery`, `duplicate-input`, `collision`, `unsafe-output`.

This is a preflight snapshot, not an output reservation. The renderer must recheck source/output identities and create outputs exclusively at execution time: files and symlinks can change after discovery. CLI argument handling, ffprobe stream validation, processing/progress, safe rendering (#7), and mapping batch failures to an exit code remain unimplemented here. Windows runs in existing PR CI; macOS CI is currently disabled.

## 日本語

Refs #6。`src/input/discover.ts` の `discoverInputs(input, options)` は、`jobs`（絶対パスの `input`・`output`）と `failures`（`path`・固定の `code`・`message`）を返します。ファイルシステム情報の読み取りのみで、出力フォルダーの作成・元ファイルの変更・動画デコード・書き出しは行いません。呼び出し側は失敗を保持し、有効なジョブを続行し、一部失敗の終了コードを非ゼロにする必要があります。

- 通常ファイルまたはフォルダーを 1 つ受け付けます。フォルダーは既定で直下のみ、`recursive: true` で子孫も探索します。拡張子 `.mp4`・`.mkv`・`.mov`・`.webm` を大小文字を区別せず候補にします。**ストリームの検証ではなく**、処理前に ffprobe で検証する必要があります。
- 既定の出力ルートは入力フォルダー内（単一ファイルなら、その隣）の `auto-cut` です。`outputDirectory` の相対パスは作業ディレクトリから解決します。配下の相対構造を保持し、`<元の名前>.cut.mp4` を出力名にします。
- 出力ツリー、入れ子の `auto-cut`、生成物 `*.cut.mp4`、`.hwvac-*`、`.tmp` の直後がドットまたは名前の終端となるファイル・フォルダーを除外します。これらは生成物・一時ファイル用の予約命名規則です。生成物・非対応ファイルの明示指定は `unsupported` とし、フォルダー内の無関係な項目は無視します。
- 探索ではファイル・フォルダーのシンボリックリンクと Windows ジャンクションを辿りません。入力への明示指定も拒否します。ハードリンクの重複はデバイス番号・inode で判定し、一定の探索順で最初のものを残します。
- 既存の出力ファイル・フォルダー・リンクを拒否します。同じ出力へ対応する入力は、拡張子違いも含め**すべて**失敗にします。出力計画の大小文字は全 OS で保守的に同一視するため、Linux で合法な大小文字違いも、移植性のため拒否する場合があります。
- 出力側の既存の祖先を実パスに解決し、リンク別名による衝突や指定出力ルート外への逸脱を防ぎます。出力ルート自体がリンクの場合は実パスを使います。入力フォルダーと同一・その祖先の出力ルート、通常ファイルを出力ルートにする指定は拒否します。
- 個別の失敗で他の有効なジョブを捨てません。コードは `input`・`unsupported`・`discovery`・`duplicate-input`・`collision`・`unsafe-output` です。

結果は事前確認時点の情報で、出力先を予約しません。探索後にファイル・リンクが変わりうるため、実行時に書き出し側が入出力の同一性を再検証し、排他的に出力を作成する必要があります。CLI 引数、ffprobe のストリーム検証、処理・進捗、安全な書き出し(#7)、一括失敗から終了コードへの変換は、ここでは未実装です。Windows は既存 PR CI 対象で、macOS CI は現在無効です。

## Recording queue / 録画処理キュー

`watchRecordings(directory, options)` polls the same discovery rules, waits for unchanged input metadata across consecutive scans and asks the caller's `isComplete` callback for a recorder completion signal before dispatch. Jobs run one at a time. Failed jobs are reported and are not retried for the same file version during the same session. An abort signal stops polling and is passed to the active job. On restart, existing outputs are excluded by discovery. The caller supplies rendering and an authoritative completion signal. OBS event wiring, the watch CLI and a persistent queue are still open in #54.

`watchRecordings(directory, options)` は探索と同じ規則でフォルダーを監視し、連続するスキャンで入力情報が変わらないことを確認します。さらに呼び出し側の `isComplete` で録画の完了が確認できたものを、1件ずつ処理します。失敗を報告し、同一セッションではファイルが変わるまで再試行しません。中断シグナルは監視と実行中ジョブに渡されます。再起動時は既存出力を探索で除外します。処理と録画完了通知は呼び出し側が提供します。OBSイベント接続、watch CLI、永続キューは #54 の残作業です。
