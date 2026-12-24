# Development / 開発

[English](#english) | [日本語](#日本語)

## English

The project is pre-development: only the tooling and a stub CLI exist.

### Requirements

- Node.js 24 or later (24 and 26 are tested in CI). Node 22 is not supported (decision of 2026-11-30; it reaches end of life on 2027-04-30), and Node 20 reached end of life on 2026-04-30. `engines` is `>=24`; `.nvmrc` pins 24; `@types/node` follows the oldest supported version (24).
- npm (bundled with Node.js)
- FFmpeg / ffprobe (with libx264) on `PATH` for the integration tests; set `HWVAC_FFMPEG` / `HWVAC_FFPROBE` to use other paths. Unit tests do not need them.

### Commands

```bash
npm ci               # install exactly what package-lock.json says
npm run check        # format check + lint + typecheck + unit tests
npm run build        # compile src/ to dist/
npm run test:unit    # tests that need no network and no external tools
npm run test:integration  # tests that need FFmpeg / ffprobe
npm run format       # apply Prettier
```

### Layout

```text
src/cli/       CLI entry point
src/core/      pure logic with no I/O (unit-testable without FFmpeg)
src/adapters/  FFmpeg / ffprobe and file-system adapters (planned)
src/report/    report generation (planned)
tests/unit/    unit tests
tests/integration/  integration tests (external tools)
docs/          investigation records and design decisions (ADR)
```

### Remote and offline environments

For a Linux remote environment (an AI coding agent's sandbox, a CI-like container):

1. Install Node.js 24 or later (the repository has `.nvmrc`) and, for integration tests, FFmpeg and ffprobe with libx264 (for example `apt-get install ffmpeg`).
2. `npm ci`, then `npm run check` (format check, lint, type check, unit tests) and, with FFmpeg available, `npm run test:integration`.

Constraints without network access:

- `npm ci` needs the npm registry or a warm cache (`npm ci --offline`); nothing else in the unit tests uses the network.
- Unit tests need neither the network nor FFmpeg. Integration tests need only a local FFmpeg and ffprobe.
- Test videos are generated locally with FFmpeg's built-in sources (`tests/helpers/fixtures.ts`), so no media is downloaded and no real recording is ever needed.
- The exact comparison with Auto-Editor (`HWVAC_REFERENCE`, see `docs/comparison-auto-editor.md`) needs a locally built reference binary and FFmpeg n9.1; it is optional and not part of CI.
- Downloading FFmpeg automatically (Issue #9) will need the network; until then it must be installed beforehand.

A Dev Container definition is not provided yet; the steps above are what one would run (Node 24 image plus FFmpeg).

### Notes

- TypeScript 7 (native compiler) is used for type checking and building, installed as the alias `typescript7` (`npm:typescript@^7`) and run through `node ./node_modules/typescript7/bin/tsc`. The regular `typescript` dependency stays on 6.x because typescript-eslint needs the JavaScript compiler API, which TypeScript 7 does not provide yet (its peer range is `<6.1.0`). When typescript-eslint supports TypeScript 7, remove the alias and move `typescript` to 7.
- The package is `"private": true` so that it cannot be published by accident. Remove it only as part of the release work (Issue #14).
- The CI workflow has an aggregate job named `CI` that depends on the required matrix jobs (Linux and Windows on Node 24 and 26) and fails if any of them failed or was cancelled. It is the single check to require in the branch ruleset (Issue #31), so the rule does not change when the matrix changes. Do not add `paths:` filters to the workflow: a required check that never runs blocks the pull request. A required job cancelled because GitHub could not provide a runner makes `CI` fail; re-run that job. **Documentation-only changes skip the tests**: a first job (`Detect code changes`) looks at the files of the pull request or push, and when every file is `*.md` (except `THIRD_PARTY_NOTICES.md`, which the unit tests read), under `docs/`, or `LICENSE`, the test jobs are skipped and `CI` passes. This is done with a detection job instead of a `paths:` filter so that `CI` always runs. When the range of changed files cannot be determined, the change counts as code. Changes to workflows, `.github/` templates, `package.json`, or anything else still run everything. If a test starts to read another documentation file, add that file to the exceptions in the `case` statement of the `Detect code changes` job in `.github/workflows/ci.yml`; otherwise a change to it would skip the tests that depend on it.
- Dependency licenses are checked by the unit test `tests/unit/licenses.test.ts` (so it runs in CI and in `npm run check`), using `package-lock.json`. Runtime dependencies may only use permissive licenses (MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, MIT-0, Unlicense) and must be listed in `THIRD_PARTY_NOTICES.md`. Development dependencies may also use MPL-2.0 (weak copyleft, build tools that are never shipped). A missing or unlisted license fails the test; after reading a license, add the package to `EXCEPTIONS` in `tests/helpers/licenses.ts` with a reason instead of loosening the lists. At the time of writing there are no runtime dependencies.
- The analysis cache (`src/adapters/level-cache.ts`) stores the per-frame levels so that thresholds, margins, and minimum durations can be tried again without analyzing the video again. An entry is keyed by the input file's absolute path, size, and modification time, the kind of analysis, and every parameter that changes the result, so a changed file or setting is analyzed again automatically. Entries are small (about 430 KB per hour at 30 fps), are written atomically, and the directory is limited to 256 MiB (the oldest entries go first). Location: `HWVAC_CACHE_DIR`, else `%LOCALAPPDATA%\hwvac\cache` (Windows), `~/Library/Caches/hwvac` (macOS), `$XDG_CACHE_HOME/hwvac` or `~/.cache/hwvac` (Linux). A cache that cannot be read or written never fails the analysis. Use `hwvac cache clear` to remove entries; `HWVAC_CACHE_DIR` selects a custom directory. `detectMedia` uses this cache and accepts `cache: { enabled: false }`; the single-file dry-run CLI supports `--no-cache` (Issue #8); video export/batch CLI work remains #6.
- Markdown files are excluded from Prettier for now; they are bilingual (English first, then Japanese) and are checked by review.
- Test media is generated at test time with FFmpeg (`tests/helpers/fixtures.ts`); nothing is committed. Fixtures: no audio, silent audio, tone bursts misaligned with motion, two audio tracks, 29.97 fps, variable frame rate, a picture where only the right half moves (for region tests), and a 0.2 s clip. Most clips show a moving pattern for frames 0–59 and a static picture for frames 60–119. The integration test also writes them into a path with a space and Japanese characters.
- Environment variables for tests: `HWVAC_FFMPEG` / `HWVAC_FFPROBE` (FFmpeg used for analysis), `HWVAC_FIXTURE_FFMPEG` (FFmpeg used to generate test media; needs libx264; defaults to `HWVAC_FFMPEG`), and `HWVAC_REFERENCE` (path of an Auto-Editor 31.11.0 binary; enables the exact comparison in `tests/integration/reference.test.ts`, see `docs/comparison-auto-editor.md`).
- CI runs the same checks on Linux and Windows for Node 24 and 26 (required), then installs the packed tarball and runs `hwvac --version`. macOS (Node 24 only) runs as a separate, informational job `macos-latest / Node 24 (not required)`: macOS is supported, but GitHub's macOS runners are often unavailable and the job gets cancelled, so it is not part of `CI` and must not be added to the required checks. Check its result before a release. The steps are shared through the local action `.github/actions/verify`. **The macOS job is temporarily commented out in the workflow (2026-11-30, maintainer's request); to bring it back, uncomment the `check-macos` job and update the documents that mention it.**

## 日本語

このプロジェクトは開発前の段階で、ツール類とスタブの CLI だけがあります。

### 必要なもの

- Node.js 24 以上(CI では 24 と 26 を確認する)。Node 22 は対象外(2026-11-30 の決定。2027-04-30 に EOL)。Node 20 は 2026-04-30 に EOL。`engines` は `>=24`、`.nvmrc` は 24。`@types/node` は、サポートする最小の版(24)に合わせる。
- npm(Node.js に同梱)
- 結合テストには、`PATH` 上の FFmpeg / ffprobe(libx264 つき)が必要。別のパスを使う場合は `HWVAC_FFMPEG` / `HWVAC_FFPROBE` を設定する。単体テストには不要。

### コマンド

```bash
npm ci               # package-lock.json のとおりに導入
npm run check        # フォーマット確認 + lint + 型検査 + 単体テスト
npm run build        # src/ を dist/ にコンパイル
npm run test:unit    # ネットワーク・外部ツールが不要なテスト
npm run test:integration  # FFmpeg / ffprobe が必要なテスト
npm run format       # Prettier を適用
```

### 構成

```text
src/cli/       CLI のエントリポイント
src/core/      I/O を持たない純粋なロジック(FFmpeg なしで単体テスト可能)
src/adapters/  FFmpeg / ffprobe・ファイルシステムのアダプター(予定)
src/report/    レポート生成(予定)
tests/unit/    単体テスト
tests/integration/  結合テスト(外部ツール)
docs/          調査記録・設計判断(ADR)
```

### リモート環境・オフライン環境

Linux のリモート環境(AI コーディングエージェントのサンドボックス、CI に近いコンテナ)の場合:

1. Node.js 24 以上(リポジトリに `.nvmrc` がある)と、結合テスト用の FFmpeg・ffprobe(libx264 つき。たとえば `apt-get install ffmpeg`)を導入する。
2. `npm ci` のあと、`npm run check`(フォーマット確認、lint、型検査、単体テスト)を実行する。FFmpeg があれば、`npm run test:integration` も実行する。

ネットワークがない場合の制約:

- `npm ci` は、npm レジストリか、温まったキャッシュ(`npm ci --offline`)が必要。単体テストのほかの部分は、ネットワークを使わない。
- 単体テストは、ネットワークも FFmpeg も不要。結合テストは、手元の FFmpeg と ffprobe だけが必要。
- 試験用の動画は、FFmpeg の組み込みの入力源でローカルに生成する(`tests/helpers/fixtures.ts`)。動画をダウンロードする必要も、実際の録画も不要。
- Auto-Editor との完全一致の比較(`HWVAC_REFERENCE`。`docs/comparison-auto-editor.md` 参照)は、手元でビルドした基準のバイナリと FFmpeg n9.1 が必要。任意で、CI には含めない。
- FFmpeg の自動ダウンロード(Issue #9)は、ネットワークが必要になる。それまでは、事前に導入しておく。

Dev Container の定義は、まだ用意していない。上の手順が、そのまま Dev Container で実行する内容になる(Node 24 のイメージ + FFmpeg)。

### 備考

- 型検査とビルドには TypeScript 7(ネイティブのコンパイラ)を使う。別名 `typescript7`(`npm:typescript@^7`)として導入し、`node ./node_modules/typescript7/bin/tsc` で実行する。通常の `typescript` の依存は 6.x のままにしている。typescript-eslint が、TypeScript 7 にまだない JavaScript のコンパイラ API を必要とするため(peer の範囲は `<6.1.0`)。typescript-eslint が TypeScript 7 に対応したら、別名を外し、`typescript` を 7 にする。
- 誤って公開しないよう、パッケージは `"private": true` にしている。外すのはリリース作業(Issue #14)の一部として行う。
- CI のワークフローには、`CI` という名前の集約ジョブがある。必須のマトリクスのジョブ(Linux と Windows の Node 24・26)に依存し、1 つでも失敗またはキャンセルされたら失敗する。ブランチのルールセット(Issue #31)で必須にするのは、このチェック 1 つ。マトリクスを変えても、ルールを直す必要がない。ワークフローに `paths:` フィルターを付けないこと。実行されない必須のチェックは、PR をマージできなくする。GitHub がランナーを用意できずにキャンセルされた必須のジョブがあると `CI` が失敗するので、そのジョブを再実行する。 **文書だけの変更では、テストをスキップする**: 最初のジョブ(`Detect code changes`)が、PR または push のファイルを調べ、すべてが `*.md`(単体テストが読む `THIRD_PARTY_NOTICES.md` を除く)、`docs/` 以下、`LICENSE` のどれかなら、テストのジョブをスキップして、`CI` を成功にする。`paths:` フィルターではなく、判定のジョブで行うのは、`CI` が必ず実行されるようにするため。変更されたファイルの範囲が分からないときは、コードの変更として扱う。ワークフロー、`.github/` のテンプレート、`package.json`、そのほかの変更では、従来どおりすべて実行する。テストがほかの文書ファイルを読むようになったときは、`.github/workflows/ci.yml` の `Detect code changes` ジョブの `case` 文の例外に、そのファイルを加える。加えないと、そのファイルの変更で、依存するテストがスキップされる。
- 依存パッケージのライセンスは、単体テスト `tests/unit/licenses.test.ts` で検査する(CI と `npm run check` で実行される)。`package-lock.json` を使う。実行時の依存は、寛容なライセンス(MIT、ISC、BSD-2-Clause、BSD-3-Clause、Apache-2.0、0BSD、BlueOak-1.0.0、CC0-1.0、MIT-0、Unlicense)に限り、`THIRD_PARTY_NOTICES.md` に載せる必要がある。開発用の依存は、MPL-2.0(弱いコピーレフト。配布しないビルドツール)も許可する。ライセンスがない、または一覧にない場合はテストが失敗する。ライセンスを読んだうえで認める場合は、一覧を緩めるのではなく、`tests/helpers/licenses.ts` の `EXCEPTIONS` に、理由つきでパッケージを加える。現時点では、実行時の依存はない。
- 解析結果のキャッシュ(`src/adapters/level-cache.ts`)は、フレームごとのレベルを保存し、閾値・余白・最小区間を、動画を再解析せずに試せるようにする。エントリのキーは、入力ファイルの絶対パス・サイズ・更新日時、解析の種類、結果を変えるすべてのパラメーターで、ファイルや設定が変われば、自動で再解析される。エントリは小さく(30fps で 1 時間あたり約 430 KB)、原子的に書き込まれ、ディレクトリは 256 MiB に制限される(古いものから削除)。場所: `HWVAC_CACHE_DIR`、なければ `%LOCALAPPDATA%\hwvac\cache`(Windows)、`~/Library/Caches/hwvac`(macOS)、`$XDG_CACHE_HOME/hwvac` または `~/.cache/hwvac`(Linux)。キャッシュの読み書きに失敗しても、解析は失敗しない。`hwvac cache clear` で削除でき、`HWVAC_CACHE_DIR` で保存先を指定できる。`detectMedia` はキャッシュを解析に接続し、`cache: { enabled: false }` に対応する。単一ファイルの dry-run CLI は `--no-cache` に対応する(#8)。動画出力・一括 CLI は #6 に残る。
- Markdown は当面 Prettier の対象外。英語を先、日本語を後の併記で、レビューで確認する。
- 試験素材はテスト時に FFmpeg で生成する(`tests/helpers/fixtures.ts`)。何もコミットしない。素材: 音声なし、無音の音声あり、動きとずらしたトーンの音声、音声 2 トラック、29.97 fps、可変フレームレート、右半分だけが動く動画(領域指定のテスト用)、0.2 秒の短い動画。多くは 0〜59 フレームが動くパターン、60〜119 フレームが静止画。結合テストは、空白と日本語を含むパスにも書き出す。
- テスト用の環境変数: `HWVAC_FFMPEG` / `HWVAC_FFPROBE`(解析に使う FFmpeg)、`HWVAC_FIXTURE_FFMPEG`(試験素材の生成に使う FFmpeg。libx264 が必要。既定は `HWVAC_FFMPEG`)、`HWVAC_REFERENCE`(Auto-Editor 31.11.0 のバイナリのパス。`tests/integration/reference.test.ts` の完全一致の比較を有効にする。`docs/comparison-auto-editor.md` 参照)。
- CI は Linux と Windows × Node 24・26 で同じ確認を行い(必須)、さらにパックした tarball をインストールして `hwvac --version` を実行する。macOS(Node 24 のみ)は、別の参考情報のジョブ `macos-latest / Node 24 (not required)` として実行する。macOS は対象だが、GitHub の macOS ランナーは確保できずにキャンセルされることが多いため、`CI` には含めず、必須のチェックにも追加しない。リリースの前に、その結果を確認する。手順は、ローカルのアクション `.github/actions/verify` で共有している。 **macOS のジョブは、ワークフローで一時的にコメントアウトしている(2026-11-30、メンテナーの依頼)。戻すときは、`check-macos` ジョブのコメントを外し、それに触れている文書も更新する。**

## Standalone build / 単体実行ファイルのビルド

Use Node.js 26.14.0 or a newer Node 26 release supporting `--build-sea`, run `npm ci`, then run `npm run build:standalone`. The build bundles the current CLI using esbuild, embeds it in the current Node executable, and checks the resulting executable with `--version` from a temporary directory. The result is written to `tmp/standalone/` for the build machine's OS and CPU. The npm package continues to ship its regular JavaScript entry point. FFmpeg and ffprobe remain external.

Node.js 26.14.0 以降の `--build-sea` 対応版を使い、`npm ci` の後に `npm run build:standalone` を実行します。esbuildで現在のCLIをまとめ、Node実行ファイルに埋め込んだ後、一時ディレクトリから `--version` を実行して確認します。出力はビルド環境のOS・CPU向けに `tmp/standalone/` に作ります。npmの配布は引き続き通常のJavaScript版で、FFmpeg・ffprobeは外部ツールです。

CI builds and smoke-tests the standalone executable on Linux x64 and Windows x64 with Node.js 26. macOS builds, platform signing, notarization and release uploads remain #51 work.

CIではNode.js 26でLinux x64とWindows x64向けの実行ファイルをビルドし、起動を確認します。macOSのビルド、各OS向けの署名・公証、リリースへのアップロードは #51 の残作業です。
