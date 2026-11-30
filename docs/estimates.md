# Effort estimates and AI-usage labels / 実装量の見積もりと AI 利用のラベル

[English](#english) | [日本語](#日本語)

## English

Open Issues carry a label `tokens:XS` … `tokens:XL` and an "Implementation effort" section in the body. This file explains what those mean and lists them in one place. Estimates made on 2026-11-30.

### What "tokens" means here

A rough amount of text an AI coding agent reads and writes to finish the Issue in one go: reading code and documents, editing, running tests, fixing CI failures, and writing the English and Japanese documents. Repeated re-reading of the same cached context is not counted. It is **not a measurement**: it is a judgement, based on how much work similar tasks in this project needed (the sizes below are relative to those tasks and were not measured with a token counter). **Expect the real value to be within about a factor of two of the estimate.**

| Label | Range | Typical work |
| --- | --- | --- |
| `tokens:XS` | up to 50k | a small follow-up, a settings or document change |
| `tokens:S` | 50k – 150k | one focused feature or study, a few files plus tests |
| `tokens:M` | 150k – 400k | a feature with several modules, tests, and bilingual documents |
| `tokens:L` | 400k – 1M | a large feature, many edge cases, several OS-specific CI iterations |
| `tokens:XL` | over 1M | should be split before starting |

For orientation: the port of the detection logic and the comparison with Auto-Editor (PR #33, including building the reference from source) was a large piece of work, roughly in the upper part of `L`; an ADR with research (for example ADR 0002) was roughly `S` to `M`. These are impressions, not measurements.

### What is not included

Human time (reviews, merging, settings that only the owner can change), CI waiting time, and work that needs real recordings or real machines (Issue #16, signing certificates for Issue #51, checking exports in editing software for Issue #45). Where such work dominates, the Issue says so.

### What changes an estimate

- Dependencies: an Issue that depends on another (for example #42 and #44 on #7 and #8) is estimated assuming the dependency is done.
- Findings from earlier work can move a label up or down; update the label when that happens.
- Scope: some Issues are estimated for a first version only (stated in the Issue).

### Estimates

Issues that are finished (#3, #10, #12) are not listed.

| Issue | Label | Range | Note |
| --- | --- | --- | --- |
| #4 comparison with Auto-Editor | XS | up to 30k | only the default thresholds are left (after #16) |
| #5 detection modes | M | 200–350k | |
| #6 CLI, discovery, output paths | L | 400–700k | Windows path edge cases |
| #7 safe export | L | 500–900k | many FFmpeg experiments |
| #8 JSON report and `--dry-run` | M | 150–250k | |
| #9 FFmpeg detection and download | L | 600k–1M | close to XL |
| #11 test media | XS | up to 40k | more cases as features land |
| #13 npm name | XS | up to 20k | re-check before publishing |
| #14 release flow | M | 150–300k | waits on owner actions |
| #15 OSS preparation | XS | up to 30k | |
| #16 real-recording validation | M | 200–400k | needs recordings and machines |
| #17 region exclusion | S | 80–150k | |
| ~~#18 external AI integration~~ | — | — | closed as not planned (2026-11-30): features that require an AI model are out of scope |
| #30 typescript-eslint and TypeScript 7 | XS | up to 30k | waiting on typescript-eslint |
| #31 branch protection | XS | up to 30k | |
| #37 flicker handling | L | 400–800k | experiments with recordings |
| #41 analysis cache | M | 150–300k | |
| #42 manual keep/cut and re-export | M | 200–350k | |
| #43 fast-forward instead of cut | L | 400–700k | |
| #44 HTML report | M | 200–350k | |
| #45 editor timeline export | L | 500–900k | EDL only: S |
| #46 audio detection improvements | M | 200–400k | |
| #47 smart cut and hardware encoding | XL | over 1M | split: hardware encoding M, smart cut XL |
| #48 faster analysis | M | 150–350k | measure first |
| #49 audio fades at cuts | S | 60–130k | |
| #50 profiles and config file | M | 200–300k | contents depend on #16 |
| #51 standalone executable | L | 400–800k | signing is extra |
| #52 license check in CI | S | 80–150k | |
| ~~#53 local transcription~~ | — | — | closed as not planned (2026-11-30): features that require an AI model are out of scope |
| #54 watch folder and queue | M | 200–400k | |

### AI-usage labels

Feature Issues also carry one of three labels that say whether the **product** needs an AI model (machine learning or generative AI) at run time. This is separate from whether a coding agent is used to develop the feature.

| Label | Meaning | Issues |
| --- | --- | --- |
| `ai:必須` (required) | the feature does not exist without an AI model. **Out of scope** (decision of 2026-11-30): the tool stays local, so such Issues are closed as not planned | #18 (external AI services), #53 (local speech recognition) — both closed |
| `ai:任意` (optional) | can be built without AI, but an AI model is named as one possible means. Because AI-model options are out of scope, only the non-AI approach is considered | #37 (flicker: recognizing the mouse pointer), #46 (audio: voice activity detection) |
| `ai:不要` (not needed) | built with ordinary signal, image, and file processing | #5, #6, #7, #8, #9, #17, #41, #42, #43, #44, #45, #47, #48, #49, #50, #51, #52, #54 |

Infrastructure and process Issues (CI, release, documents, checks) are not labelled. The project stays local-only (see the specification and `AGENTS.md`); Issues that need an AI model are therefore closed as not planned, and the label is kept only to find them.

## 日本語

未了の Issue には、ラベル `tokens:XS` 〜 `tokens:XL` と、本文の「実装量の見積もり」の節が付いている。このファイルは、その意味の説明と、一覧。見積もりは 2026-11-30 に行った。

### ここでの「トークン」の意味

AI のコーディングエージェントが、その Issue を一度に仕上げるまでに読み書きする文章量の、おおまかな目安。コードや文書の読み込み、編集、テストの実行、CI の失敗の修正、英語・日本語の文書の作成を含む。同じキャッシュ済みの文脈を繰り返し読み直す分は、数えない。**計測した値ではなく、判断による見積もり**で、このプロジェクトで似た作業にどれだけかかったかを基準にしている(下の大きさは、それらとの相対的なもので、トークンの計測器では測っていない)。**実際の値は、見積もりのおよそ 2 倍の幅に収まる、と見てほしい。**

| ラベル | 範囲 | 典型的な作業 |
| --- | --- | --- |
| `tokens:XS` | 50k 以下 | 小さな追従作業、設定や文書の変更 |
| `tokens:S` | 50k〜150k | 1 つに絞った機能や調査。数ファイルとテスト |
| `tokens:M` | 150k〜400k | 複数のモジュールにまたがる機能、テスト、英日併記の文書 |
| `tokens:L` | 400k〜1M | 大きな機能、多くの境界条件、OS ごとの CI の反復 |
| `tokens:XL` | 1M 超 | 着手前に分割したほうがよい |

目安として: 検出ロジックの移植と Auto-Editor との比較(PR #33。基準のソースビルドを含む)は大きな作業で、`L` の上のほうだった。調査を伴う ADR(たとえば ADR 0002)は、`S`〜`M` 程度だった。これらは印象で、計測値ではない。

### 含まないもの

人の時間(レビュー、マージ、オーナーだけが変えられる設定)、CI の待ち時間、実録画や実機が必要な作業(Issue #16、Issue #51 の署名の証明書、Issue #45 の編集ソフトでの出力の確認)。そうした作業が支配的な Issue には、その旨を書いてある。

### 見積もりが変わる要因

- 依存: ほかの Issue に依存するもの(たとえば #42 と #44 は、#7 と #8 に依存)は、依存先が終わっている前提で見積もっている。
- 先行の作業での発見によって、ラベルが上下することがある。そのときは、ラベルを更新する。
- 範囲: 最初の版だけを見積もっているものがある(各 Issue に明記)。

### 見積もり一覧

完了済みの Issue(#3、#10、#12)は、載せていない。

| Issue | ラベル | 範囲 | 備考 |
| --- | --- | --- | --- |
| #4 Auto-Editor との比較 | XS | 30k 以下 | 残りは既定の閾値のみ(#16 の後) |
| #5 検出モード | M | 200〜350k | |
| #6 CLI・探索・出力先 | L | 400〜700k | Windows のパスの境界条件 |
| #7 安全な書き出し | L | 500〜900k | FFmpeg の実験が多い |
| #8 JSON レポートと `--dry-run` | M | 150〜250k | |
| #9 FFmpeg の検出と自動導入 | L | 600k〜1M | XL に近い |
| #11 試験素材 | XS | 40k 以下 | 機能の実装に合わせてケースを追加 |
| #13 npm 名 | XS | 20k 以下 | 公開前に再確認 |
| #14 リリースフロー | M | 150〜300k | オーナーの操作の待ちが入る |
| #15 OSS 公開準備 | XS | 30k 以下 | |
| #16 実録画の検証 | M | 200〜400k | 録画と実機が必要 |
| #17 領域の除外 | S | 80〜150k | |
| ~~#18 外部 AI 連携~~ | — | — | 2026-11-30 に、実施しないとしてクローズ: AI のモデルを必要とする機能は対象外 |
| #30 typescript-eslint と TypeScript 7 | XS | 30k 以下 | typescript-eslint の対応待ち |
| #31 ブランチ保護 | XS | 30k 以下 | |
| #37 ちらつきの扱い | L | 400〜800k | 録画での実験が必要 |
| #41 解析結果のキャッシュ | M | 150〜300k | |
| #42 手動の保持・除外と再書き出し | M | 200〜350k | |
| #43 早送り化 | L | 400〜700k | |
| #44 HTML レポート | M | 200〜350k | |
| #45 編集ソフト向けの出力 | L | 500〜900k | EDL だけなら S |
| #46 音声検出の改善 | M | 200〜400k | |
| #47 スマートカットとハードウェアエンコード | XL | 1M 超 | 分割: ハードウェアエンコード M、スマートカット XL |
| #48 解析の高速化 | M | 150〜350k | まず実測 |
| #49 カット点の音のフェード | S | 60〜130k | |
| #50 プロファイルと設定ファイル | M | 200〜300k | 中身は #16 に依存 |
| #51 単体実行ファイル | L | 400〜800k | 署名は別 |
| #52 ライセンスの CI 検査 | S | 80〜150k | |
| ~~#53 ローカル文字起こし~~ | — | — | 2026-11-30 に、実施しないとしてクローズ: AI のモデルを必要とする機能は対象外 |
| #54 フォルダの監視とキュー | M | 200〜400k | |

### AI 利用のラベル

機能の Issue には、**製品が**実行時に AI のモデル(機械学習・生成 AI)を必要とするかを示す、次の 3 つのラベルのどれかも付けている。これは、機能の開発にコーディングエージェントを使うかどうかとは別。

| ラベル | 意味 | Issue |
| --- | --- | --- |
| `ai:必須` | AI のモデルがないと、その機能が成立しない。**対象外**(2026-11-30 の決定): このツールはローカルで完結させるため、該当する Issue は、実施しないとしてクローズする | #18(外部の AI サービス)、#53(ローカルの音声認識)— どちらもクローズ済み |
| `ai:任意` | AI なしで作れるが、手段の 1 つとして AI のモデルが挙がっている。AI のモデルを使う案は対象外なので、AI を使わない案だけを検討する | #37(ちらつき: マウスカーソルの認識)、#46(音声: 声の区間の検出) |
| `ai:不要` | 通常の信号処理・画像処理・ファイル処理で作れる | #5、#6、#7、#8、#9、#17、#41、#42、#43、#44、#45、#47、#48、#49、#50、#51、#52、#54 |

基盤・運用の Issue(CI、リリース、文書、検査)には付けていない。このプロジェクトはローカルで完結させる方針(仕様書と `AGENTS.md`)のため、AI のモデルが必要な Issue は、実施しないとしてクローズする。ラベルは、それらを見つけるためだけに残す。
