# hw-video-auto-cut (`hwvac`)

[English](#english) | [日本語](#日本語)

## English

> **Status: pre-release. Single-file `--dry-run` analysis with JSON/HTML/EDL reports, `cache clear` and the `doctor` command are available from a built checkout, and so is writing cut videos from a file or folder.** Thresholds are not calibrated, and only a few real recordings have been checked. The npm package is not published yet, so run it from a checkout as in the [quick start](#quick-start).

### Quick start

These commands work today. They need the [requirements](#requirements) below and a checkout of this repository:

```sh
npm ci
npm run build
node dist/cli/index.js doctor
node dist/cli/index.js recording.mkv --mode auto --motion-threshold 0.02 --audio-threshold 0.04 --margin-before 0.2s --margin-after 0.2s --dry-run --report html --report-file plan.html
node dist/cli/index.js recording.mkv --mode auto --motion-threshold 0.02 --audio-threshold 0.04 --margin-before 0.2s --margin-after 0.2s
```

1. `doctor` checks FFmpeg and ffprobe.
2. The first `recording.mkv` command only analyzes: it writes the planned cuts to `plan.html` (`--report json` for JSON). Open it and check what would be removed.
3. The same command without `--dry-run`, `--report` and `--report-file` writes the video to `auto-cut/recording.cut.mp4` beside the source. The source is never changed.

0.02 and 0.04 are examples, not calibrated defaults: adjust them, and the margins, until the plan looks right. With the same settings, both commands keep the same frames. Folders, audio tracks and fast-forward are in [docs/cutting.md](docs/cutting.md); all options are in [docs/dry-run.md](docs/dry-run.md).

### About

This project aims to be a cross-platform CLI that detects low-motion and silent segments in long recordings (for example, OBS captures), removes the unneeded parts, and produces a cut video plus timing information (a JSON report) for review.

- Targets: silent Live2D production recordings, production videos with narration, and game streams
- Language: TypeScript, distributed via npm
- Platforms: Windows and macOS (officially supported); Linux (development and CI)
- External dependency: FFmpeg / ffprobe (planned to be installed automatically when a supported build is missing)
- Based on the source of [Auto-Editor](https://github.com/WyattBlue/auto-editor): the needed parts are ported to TypeScript and extended. Users are not required to install the Auto-Editor CLI.
- Videos are processed locally and never uploaded. The tool is meant to work entirely on your machine, apart from the external tools it needs (FFmpeg / ffprobe). **Features that require an AI model are out of scope** (decision of 2026-11-30).

### Caution

"Little motion" or "silence" does not mean "unneeded". Important still scenes or quiet speech may be removed by mistake. Reviewing the planned intervals with `--dry-run` first is recommended.

### Requirements

- Node.js 24 or later (`engines` is `>=24`).
- FFmpeg and ffprobe, version 6.1 or later, on your `PATH` (or given by explicit path). Automatic download of a pinned build when none is found is planned (see [ADR 0002](docs/adr/0002-ffmpeg-acquisition.md)); it is not implemented yet.


From a built checkout, run `node dist/cli/index.js doctor` to check both installed tools. The command checks the minimum version and lists missing FFmpeg features required by the accepted design. It reads explicit paths from `--ffmpeg` and `--ffprobe` first, then `HWVAC_FFMPEG` and `HWVAC_FFPROBE`, then uses `PATH`. Exit status is 0 when both checks pass, 1 for a dependency problem and 2 for invalid arguments.

### Silent and narrated recordings (planned behavior)

| Input | What decides which parts are kept |
| --- | --- |
| No audio track, or all-silent audio (for example Live2D production recordings) | `motion`: frames that differ enough from the previous frame |
| Narrated production video | `combined`: motion **or** audio above the threshold |
| Game stream | `combined`, tuned per game |
| Conversation | `audio`: sound above the threshold |
| Not sure | `auto`: looks at the audio track and chooses `motion` or `combined`, and says which |

### Known limitations

- Output is limited to H.264/AAC MP4 from constant-frame-rate SDR sources, with one audio track ([details](docs/cutting.md)).
- The detection is verified mainly against generated clips and Auto-Editor's own results. Only a few real OBS recordings, the longest 46 minutes, have been checked; 4K and variable-frame-rate screen captures have not (Issue #16). Thresholds depend on the recording and the default values are not decided.
- A constantly playing background track keeps audio detection "on", and always-moving screen elements (clocks, meters) keep motion detection "on"; regions (and, later, flicker handling) help but are not a guarantee.
- Windows and Linux are tested on every change; macOS is supported but its CI job is informational because GitHub's macOS runners are often unavailable. **At the moment the macOS CI job is switched off altogether, so macOS is not tested automatically.**

### Roadmap and progress

Work items are tracked in [Issues](https://github.com/harmowood/hw-video-auto-cut/issues). Setup and commands for contributors are in [docs/development.md](docs/development.md).

### Documents

- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute
- [AGENTS.md](AGENTS.md): shared rules for AI agents
- [SECURITY.md](SECURITY.md): reporting vulnerabilities
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): origins and licenses of third-party code and dependencies
- [CHANGELOG.md](CHANGELOG.md): change history
- [docs/](docs/): investigation records and design decisions

### License

[MIT](LICENSE). See `THIRD_PARTY_NOTICES.md` for the licenses of ported code and dependencies.

## 日本語

> **状態: リリース前。ビルドしたチェックアウトで、単一ファイルの `--dry-run` 解析(JSON・HTML・EDL のレポート)、`cache clear`、`doctor` コマンドと、ファイル・フォルダーからのカット済み動画の書き出しを使えます。** 閾値は未調整で、実録画での確認は数本だけです。npm パッケージは未公開のため、[クイックスタート](#クイックスタート)のとおり、チェックアウトから実行してください。

### クイックスタート

今すぐ使えるコマンドです。下の[必要なもの](#必要なもの)と、このリポジトリのチェックアウトが必要です。

```sh
npm ci
npm run build
node dist/cli/index.js doctor
node dist/cli/index.js recording.mkv --mode auto --motion-threshold 0.02 --audio-threshold 0.04 --margin-before 0.2s --margin-after 0.2s --dry-run --report html --report-file plan.html
node dist/cli/index.js recording.mkv --mode auto --motion-threshold 0.02 --audio-threshold 0.04 --margin-before 0.2s --margin-after 0.2s
```

1. `doctor` で、FFmpeg と ffprobe を確認します。
2. 1つ目の `recording.mkv` のコマンドは、解析だけを行い、予定のカットを `plan.html` に書きます(JSON なら `--report json`)。開いて、何が消えるかを確認してください。
3. 同じコマンドから `--dry-run`・`--report`・`--report-file` を外すと、元動画の隣の `auto-cut/recording.cut.mp4` に動画を書き出します。元動画は変更しません。

0.02 と 0.04 は例で、調整済みの既定値ではありません。予定が良くなるまで、閾値と余白を調整してください。同じ設定なら、どちらのコマンドでも同じフレームが残ります。フォルダー、音声トラック、早送りは [docs/cutting.md](docs/cutting.md)、全オプションは [docs/dry-run.md](docs/dry-run.md) にあります。

### 概要

OBS などで録画した長時間動画から、変化の少ない区間や無音区間を検出して不要な部分を省き、カット済み動画と確認用の時間情報(JSON レポート)を生成する、クロスプラットフォームの CLI を目指すプロジェクトです。

- 対象: 無音の Live2D 制作記録、声入りの制作動画、ゲーム実況
- 言語: TypeScript(npm で配布)
- 対応 OS: Windows / macOS(正式)、Linux(開発・CI)
- 外部依存: FFmpeg / ffprobe(対応版がなければ自動導入する方針)
- [Auto-Editor](https://github.com/WyattBlue/auto-editor) のソースを基に、必要部分を TypeScript へ移植・拡張する方針。利用者に Auto-Editor CLI の導入は求めません。
- 動画はローカルで処理し、クラウドへ送信しません。必要な外部ツール(FFmpeg / ffprobe)を除き、すべて手元のマシンで完結させる方針で、**AI のモデルを必要とする機能は、対象外**です(2026-11-30 の決定)。

### 注意

「動きが少ない・無音」は「不要」と同義ではありません。重要な静止場面や小声を誤って削る可能性があります。初回は `--dry-run` で予定区間を確認してください。

### 必要なもの

- Node.js 24 以上(`engines` は `>=24`)。
- FFmpeg と ffprobe(6.1 以上)が `PATH` 上にあること(または明示パスの指定)。見つからないときに、固定した版を自動でダウンロードする機能は予定です([ADR 0002](docs/adr/0002-ffmpeg-acquisition.md))。まだ実装されていません。


ビルド済みのチェックアウトで `node dist/cli/index.js doctor` を実行すると、両ツールの最低バージョンと設計上必要な FFmpeg 機能を確認できます。各ツールの優先順は `--ffmpeg`・`--ffprobe` の明示パス、`HWVAC_FFMPEG`・`HWVAC_FFPROBE`、`PATH` です。終了コードは両方成功で 0、依存ツールの問題で 1、引数不正で 2 です。

### 無音・声入りの録画での違い(予定の動作)

| 入力 | 残す部分の判断 |
| --- | --- |
| 音声なし、または全編無音(たとえば Live2D の制作記録) | `motion`: 直前のフレームから十分に変わったフレーム |
| 声入りの制作動画 | `combined`: 動き**または**音声が閾値以上 |
| ゲーム実況 | `combined`。ゲームごとに調整 |
| 会話 | `audio`: 閾値以上の音 |
| 迷うとき | `auto`: 音声トラックを見て、`motion` か `combined` を選び、どちらにしたかを表示 |

### 既知の制約

- 書き出しは、固定フレームレートの SDR 動画から、音声1トラックの H.264/AAC MP4 を作る場合だけに対応しています([詳細](docs/cutting.md))。
- 検出は、主に、生成した動画と、Auto-Editor 自身の結果との比較で検証しています。実際の OBS の録画で確認したのは数本(最長46分)だけで、4K と可変フレームレートの画面録画は、まだ検証していません(Issue #16)。閾値は録画によって変わり、既定値は未決定です。
- 常時流れている BGM は、音声の検出を「ずっとオン」にし、常に動く画面の要素(時計、メーター)は、動きの検出を「ずっとオン」にします。領域の指定(将来はちらつきの扱いも)で軽減できますが、保証はできません。
- Windows と Linux は、変更のたびにテストします。macOS は対象ですが、GitHub の macOS ランナーが使えないことが多いため、CI のジョブは参考情報です。 **現時点では、macOS の CI のジョブは、完全に止めているため、macOS は自動ではテストされません。**

### ロードマップ・進捗

作業項目は [Issues](https://github.com/harmowood/hw-video-auto-cut/issues) で管理しています。開発者向けのセットアップとコマンドは [docs/development.md](docs/development.md) にあります。

### ドキュメント

- [CONTRIBUTING.md](CONTRIBUTING.md): 貢献方法
- [AGENTS.md](AGENTS.md): AI エージェント向け共通ルール
- [SECURITY.md](SECURITY.md): 脆弱性の報告
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): 第三者コード・依存物の由来とライセンス
- [CHANGELOG.md](CHANGELOG.md): 変更履歴
- [docs/](docs/): 調査記録・設計判断

### ライセンス

[MIT](LICENSE)。移植元・依存物のライセンスは `THIRD_PARTY_NOTICES.md` を参照してください。
