# ADR 0002: FFmpeg / ffprobe discovery and automatic acquisition / FFmpeg / ffprobe の検出と自動取得

[English](#english) | [日本語](#日本語)

## English

- Status: **Accepted** (2026-11-30, maintainer; Issue #9). The proposals were accepted as written: minimum FFmpeg 6.1, system `tar` for extraction, BtbN for Windows/Linux and martin-riedl.de for macOS.
- Decided by the maintainer: **GPL builds are acceptable**, because H.264 output (libx264) is required.
- Items marked **[Decision needed]** or **[Unverified]** must be settled before implementation.
- Research date: 2026-11-30. Facts below come from the distributors' pages and files fetched on that date; **no downloaded binary was executed** (running third-party binaries was not permitted in the research session). Everything that needs execution is listed in §8.

### 1. Context

`hwvac` uses FFmpeg and ffprobe as external programs (ADR 0001). It does not bundle them. When no usable build is found, it should install a pinned, checksum-verified build into a per-user directory, without administrator rights or changes to the system `PATH`.

### 2. Decision 1 — Build flavor

Use **GPL builds** that include **ffprobe** and **libx264**. Reasons: the specification's first-choice output is H.264/MP4, and LGPL builds (for example BtbN's `lgpl` variants) do not include libx264.

- hwvac does not redistribute FFmpeg. It downloads the build on the user's machine from the distributor. On install it shows the source, version, size, and license, and links to the distributor's source/build information.
- `THIRD_PARTY_NOTICES.md` records the adopted builds and their licenses. A maintainer must confirm the legal conditions of the chosen builds before the first release (this document is not legal advice).

### 3. Decision 2 — Sources (what was observed)

| Platform | Source | Observed facts | Notes |
| --- | --- | --- | --- |
| Windows x64, Windows arm64 | BtbN/FFmpeg-Builds (GitHub Releases) | Assets `ffmpeg-n9.1-latest-win64-gpl-9.1.zip`, `…winarm64-gpl…`; every release has a `checksums.sha256` listing all assets; `gpl` and `lgpl` variants exist, plus `-shared` | Same source as Linux. `latest` is rolling |
| Windows x64 (alternative) | gyan.dev | `release-version` returned `9.1`; `ffmpeg-release-essentials.zip` redirects to a versioned file `packages/ffmpeg-9.1-essentials_build.zip`; a `.sha256` file is published | x64 only |
| Linux x64, Linux arm64 | BtbN/FFmpeg-Builds | Assets `ffmpeg-n9.1-latest-linux64-gpl-9.1.tar.xz` (64,523,568 bytes; published SHA-256 `a9e47f20…adb69`), `…linuxarm64-gpl…` | Linux is a development/CI platform, not an officially supported one |
| Linux (alternative) | johnvansickle.com | Static GPLv3 builds for amd64/arm64; current release is **7.0.2**; only **MD5** checksums | Older version, weaker checksum |
| macOS arm64, macOS x64 | ffmpeg.martin-riedl.de | Separate `ffmpeg.zip` / `ffprobe.zip` per build, each with a `.sha256` file; build paths contain a timestamp and version (for example `…/macos/arm64/<timestamp>_N-129349-…/`); the arm64 build is a **snapshot** (`9.1.git`) configured with `--enable-gpl --enable-version3 --enable-libx264` | Only source found with both architectures plus SHA-256 |
| macOS arm64 (alternative) | osxexperts.net | ffmpeg/ffprobe 9.1 (Apple Silicon) and 8.0 (Intel); SHA-256 printed on the web page only; the page says the files are "for educational purposes only" and the user must remove quarantine / ad-hoc sign them | Unclear terms; manual steps |
| macOS x64 (alternative) | evermeet.cx | Release 9.1 as zip/7z with PGP `.sig`; **x86_64 only** (Apple Silicon would need Rosetta) | Separate zips for ffmpeg and ffprobe |

Proposal: **BtbN for Windows and Linux, martin-riedl.de for macOS.** BtbN's tag list showed daily builds for the most recent days plus month-end builds back to 2024-12-31, so a month-end autobuild tag is expected to stay available; **[Unverified]** the retention policy is not documented in what was fetched.

### 4. Decision 3 — Pinning and verification

- The manifest (planned: `src/adapters/ffmpeg-manifest.ts`) pins, per platform: URL (never a rolling `latest` URL), version, archive size, **SHA-256**, license text, and the archive layout (path of `ffmpeg` and `ffprobe`).
- Pins are produced by a maintainer script that downloads from the official URL over HTTPS and cross-checks the result with the distributor's own checksum when one exists (BtbN `checksums.sha256`, gyan.dev `.sha256`, martin-riedl `.sha256`). Updates go through a reviewed pull request.
- At install time: stream the download to a temporary file in the target directory while computing SHA-256; compare with the pin; on mismatch delete the file and stop. Only a matching archive is extracted.
- After extraction, run `ffmpeg -version` and `ffprobe -version` and check the required features (see §5) before declaring success.

### 5. Decision 4 — Discovery and compatibility

Order (as in the specification): explicit path (`--ffmpeg`, `--ffprobe`, or `HWVAC_FFMPEG` / `HWVAC_FFPROBE`) → managed copy in the application directory → `PATH`. A working existing installation is never overwritten.

A candidate is accepted when:

- `-version` runs and reports a supported version. **[Decision needed]** Proposed minimum: **6.1** (the tests in this repository ran on 6.1.1; `-fps_mode`, used by ADR 0001, exists since 5.1). The pinned version is 9.1.
- The encoders, filters, and options used by hwvac exist (`libx264`, `aac`, `scale`, `gblur`, `format`, `showinfo`, `crop`, `-fps_mode`).

If an explicit path is given and invalid, fail with a clear message instead of silently falling back.

### 6. Decision 5 — Install location, safety, and offline behavior

- Managed directory (no administrator rights): Windows `%LOCALAPPDATA%\hwvac\ffmpeg\<version>\`; macOS `~/Library/Application Support/hwvac/ffmpeg/<version>/`; Linux `$XDG_DATA_HOME/hwvac/ffmpeg/<version>/` (default `~/.local/share/...`). Implemented without extra dependencies.
- Consent: show source, version, download size, and license, then ask for confirmation. Non-interactive runs (no TTY, CI) never download unless explicitly allowed (`--yes` or `HWVAC_AUTO_DOWNLOAD=1`); otherwise they fail with manual-install instructions. `--no-auto-download` / `HWVAC_AUTO_DOWNLOAD=0` disables downloading entirely.
- Failure modes (hash mismatch, unsupported OS/CPU, no space or permission, network or execution failure, offline) stop the install, remove partial files, and print how to install manually and how to pass explicit paths.
- Archive extraction must reject absolute paths, `..` segments, and links that point outside the target; limit the number of entries and total size; extract into a temporary directory and move it into place atomically; use a lock so two runs cannot install at once.
- **[Decision needed]** Extraction tool: Node has no built-in ZIP or XZ support. Proposal: use the system `tar` (GNU tar on Linux for `.tar.xz`; bsdtar on macOS and Windows 10+ for ZIP), after listing the archive with `tar -t` and validating every path. Alternative: a small ZIP library as a dependency plus system `tar` for XZ.
- Proxies: Node's built-in `fetch` does not read `HTTPS_PROXY` by default; support for proxy environments (including `NODE_USE_ENV_PROXY` in newer Node versions) must be checked.
- Commands (names provisional, finalized with the CLI design in Issue #6): `hwvac doctor` (diagnose), `hwvac setup ffmpeg` (install/pre-install), `hwvac setup ffmpeg --update` / `--remove` (explicit update/delete).

### 7. macOS-specific risk

Binaries downloaded by a program (not a browser) do not get the quarantine attribute, but Apple Silicon only runs signed binaries. **[Unverified]** whether the martin-riedl builds are signed or need ad-hoc signing; this must be tested on a real Apple Silicon Mac.

### 8. Not verified (needs execution or real machines)

- That the pinned Linux/Windows/macOS archives run and contain `libx264`, `ffprobe`, and the required filters (research only read distributor pages; the download-and-run attempt was blocked).
- Windows arm64 and macOS Intel behavior; code signing on Apple Silicon.
- Retention of old build URLs at each distributor; whether martin-riedl build paths stay available.
- Behavior behind proxies and offline.
- The final text of the license notice shown at install time.

### 9. Consequences

- A distributor going away or removing a pinned file breaks automatic install; the manifest can be updated by a new release, and manual installation (explicit path) always works.
- Two sources (BtbN, martin-riedl) must be monitored for changes.

## 日本語

- 状態: **承認済み**(2026-11-30、メンテナー。Issue #9)。提案は記載どおり承認された: 最小の FFmpeg は 6.1、展開はシステムの `tar`、取得元は Windows と Linux が BtbN、macOS が martin-riedl.de。
- メンテナーの決定: H.264 出力(libx264)が必須のため、**GPL ビルドで問題ない**。
- **[要決定]** と **[未検証]** の項目は、実装前に決める。
- 調査日: 2026-11-30。以下の事実は、その日に取得した配布元のページとファイルによる。**ダウンロードしたバイナリは実行していない**(調査したセッションでは、第三者のバイナリの実行が許可されなかった)。実行が必要な項目は §8 にまとめた。

### 1. 背景

`hwvac` は FFmpeg と ffprobe を外部プログラムとして使う(ADR 0001)。同梱はしない。使えるビルドが見つからないとき、固定版でチェックサムを検証したものを、管理者権限やシステム `PATH` の変更なしで、ユーザー単位のディレクトリへ導入したい。

### 2. 決定 1 — ビルドの種類

**ffprobe** と **libx264** を含む **GPL ビルド**を使う。理由: 仕様書の第一候補の出力が H.264/MP4 で、LGPL ビルド(たとえば BtbN の `lgpl` 版)には libx264 が含まれないため。

- hwvac は FFmpeg を再配布しない。利用者の端末上で、配布元から取得する。導入時に、取得元・版・サイズ・ライセンスを表示し、配布元のソース/ビルド情報へのリンクを示す。
- 採用したビルドとそのライセンスは `THIRD_PARTY_NOTICES.md` に記録する。初回リリースの前に、メンテナーが採用ビルドの法的な条件を確認する(本書は法的助言ではない)。

### 3. 決定 2 — 取得元(確認できた事実)

| プラットフォーム | 取得元 | 確認できた事実 | 備考 |
| --- | --- | --- | --- |
| Windows x64、Windows arm64 | BtbN/FFmpeg-Builds(GitHub Releases) | `ffmpeg-n9.1-latest-win64-gpl-9.1.zip`、`…winarm64-gpl…` などがある。各リリースに全アセットを列挙した `checksums.sha256` がある。`gpl` と `lgpl`、さらに `-shared` の版がある | Linux と同じ取得元。`latest` は更新され続ける |
| Windows x64(代替) | gyan.dev | `release-version` は `9.1`。`ffmpeg-release-essentials.zip` は版つきファイル `packages/ffmpeg-9.1-essentials_build.zip` へ転送される。`.sha256` が公開されている | x64 のみ |
| Linux x64、Linux arm64 | BtbN/FFmpeg-Builds | `ffmpeg-n9.1-latest-linux64-gpl-9.1.tar.xz`(64,523,568 バイト。公開されている SHA-256 は `a9e47f20…adb69`)、`…linuxarm64-gpl…` がある | Linux は開発・CI 用で、正式対応ではない |
| Linux(代替) | johnvansickle.com | amd64/arm64 の静的 GPLv3 ビルド。現行リリースは **7.0.2**。チェックサムは **MD5** のみ | 版が古く、チェックサムが弱い |
| macOS arm64、macOS x64 | ffmpeg.martin-riedl.de | ビルドごとに `ffmpeg.zip` / `ffprobe.zip` が別々にあり、それぞれ `.sha256` がある。ビルドのパスにはタイムスタンプと版が入る(例: `…/macos/arm64/<タイムスタンプ>_N-129349-…/`)。arm64 は**スナップショット**(`9.1.git`)で、`--enable-gpl --enable-version3 --enable-libx264` で構成されている | 両アーキテクチャと SHA-256 がそろう取得元は、ここだけだった |
| macOS arm64(代替) | osxexperts.net | ffmpeg/ffprobe の 9.1(Apple Silicon)と 8.0(Intel)。SHA-256 は Web ページ上にのみ表示。ページに「教育目的のみ」とあり、隔離属性の解除や ad-hoc 署名を利用者が行う必要がある | 条件が不明確で、手作業が必要 |
| macOS x64(代替) | evermeet.cx | リリース 9.1 の zip/7z と PGP の `.sig`。**x86_64 のみ**(Apple Silicon は Rosetta が必要) | ffmpeg と ffprobe の zip が別 |

提案: **Windows と Linux は BtbN、macOS は martin-riedl.de。** BtbN のタグ一覧には、直近の日次ビルドと、2024-12-31 までさかのぼる月末のビルドがあった。そのため、月末の autobuild タグは残り続けると見込まれる。**[未検証]** 保持の方針は、取得した情報には記載がなかった。

### 4. 決定 3 — 固定と検証

- マニフェスト(予定: `src/adapters/ffmpeg-manifest.ts`)に、プラットフォームごとに次を固定する: URL(更新され続ける `latest` の URL は使わない)、版、アーカイブのサイズ、**SHA-256**、ライセンス文、アーカイブ内の構成(`ffmpeg` と `ffprobe` のパス)。
- 固定値は、メンテナーが用意するスクリプトで作る。公式の URL から HTTPS でダウンロードし、配布元のチェックサムがあれば照合する(BtbN の `checksums.sha256`、gyan.dev の `.sha256`、martin-riedl の `.sha256`)。更新は、レビューを経た PR で行う。
- 導入時: ダウンロードを、導入先のディレクトリの一時ファイルへストリームで書きながら SHA-256 を計算し、固定値と比較する。不一致なら削除して中断する。一致したアーカイブだけを展開する。
- 展開後に `ffmpeg -version` と `ffprobe -version` を実行し、必要な機能(§5)を確認してから成功とする。

### 5. 決定 4 — 検出と互換性

順序(仕様書どおり): 明示パス(`--ffmpeg`、`--ffprobe`、または `HWVAC_FFMPEG` / `HWVAC_FFPROBE`)→ アプリ管理ディレクトリの管理済みの版 → `PATH` 上のもの。正常に動く既存環境は上書きしない。

次を満たす候補を採用する:

- `-version` が動き、対応する版であること。**[要決定]** 最小版の提案は **6.1**(このリポジトリのテストは 6.1.1 で実行した。ADR 0001 で使う `-fps_mode` は 5.1 から存在する)。固定する版は 9.1。
- hwvac が使うエンコーダー・フィルター・オプションがあること(`libx264`、`aac`、`scale`、`gblur`、`format`、`showinfo`、`crop`、`-fps_mode`)。

明示パスが無効な場合は、黙って別のものにフォールバックせず、分かりやすいメッセージで失敗する。

### 6. 決定 5 — 導入先・安全性・オフライン時の挙動

- 管理ディレクトリ(管理者権限は不要): Windows は `%LOCALAPPDATA%\hwvac\ffmpeg\<版>\`、macOS は `~/Library/Application Support/hwvac/ffmpeg/<版>/`、Linux は `$XDG_DATA_HOME/hwvac/ffmpeg/<版>/`(既定は `~/.local/share/...`)。追加の依存パッケージなしで実装する。
- 同意: 取得元・版・ダウンロードサイズ・ライセンスを表示してから、確認する。非対話の実行(TTY なし、CI)では、明示的に許可(`--yes` または `HWVAC_AUTO_DOWNLOAD=1`)しない限りダウンロードせず、手動導入の案内つきで失敗する。`--no-auto-download` / `HWVAC_AUTO_DOWNLOAD=0` で、ダウンロードを完全に無効にできる。
- 失敗した場合(ハッシュ不一致、非対応の OS/CPU、容量・権限不足、ネットワーク・実行の失敗、オフライン)は、導入を中断して途中のファイルを削除し、手動導入の方法と明示パスの渡し方を案内する。
- アーカイブの展開では、絶対パス、`..` を含むパス、導入先の外を指すリンクを拒否する。エントリ数と合計サイズに上限を設ける。一時ディレクトリへ展開してから、まとめて原子的に移動する。ロックで、2 つの実行が同時に導入しないようにする。
- **[要決定]** 展開ツール: Node には ZIP も XZ も標準では扱えない。提案: システムの `tar` を使う(Linux の `.tar.xz` は GNU tar、macOS と Windows 10 以降の ZIP は bsdtar)。使う前に `tar -t` で一覧を取り、すべてのパスを検証する。代替案: 小さな ZIP ライブラリを依存に加え、XZ はシステムの `tar` を使う。
- プロキシ: Node 標準の `fetch` は、既定では `HTTPS_PROXY` を読まない。プロキシ環境(新しい Node の `NODE_USE_ENV_PROXY` を含む)への対応を確認する必要がある。
- コマンド(名前は仮。Issue #6 の CLI 設計で確定): `hwvac doctor`(診断)、`hwvac setup ffmpeg`(導入・事前導入)、`hwvac setup ffmpeg --update` / `--remove`(明示的な更新・削除)。

### 7. macOS 固有のリスク

プログラムがダウンロードしたバイナリ(ブラウザ経由でないもの)には隔離属性が付かないが、Apple Silicon は署名されたバイナリしか実行できない。**[未検証]** martin-riedl のビルドが署名済みか、ad-hoc 署名が必要か。実際の Apple Silicon の Mac で確認する必要がある。

### 8. 未検証の事項(実行や実機が必要)

- 固定した Linux/Windows/macOS のアーカイブが実行でき、`libx264`・`ffprobe`・必要なフィルターを含むこと(調査では配布元のページを読んだだけで、ダウンロードして実行する試みは許可されなかった)。
- Windows arm64 と macOS Intel の動作、Apple Silicon でのコード署名。
- 各配布元での古いビルドの URL の保持、martin-riedl のビルドのパスが残り続けるか。
- プロキシ環境とオフライン時の挙動。
- 導入時に表示するライセンス表示の最終的な文面。

### 9. 影響

- 配布元がなくなる、または固定したファイルを削除すると、自動導入が壊れる。マニフェストは新しいリリースで更新でき、手動導入(明示パス)は常に使える。
- 2 つの取得元(BtbN と martin-riedl)の変更を監視する必要がある。
