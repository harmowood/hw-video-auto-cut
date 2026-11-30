# Development / 開発

[English](#english) | [日本語](#日本語)

## English

The project is pre-development: only the tooling and a stub CLI exist.

### Requirements

- Node.js 22, 24, or 26 (the non-EOL LTS lines as of 2026-11-30; Node 20 reached end of life on 2026-04-30). `engines` is `>=22`; `.nvmrc` pins 22.
- npm (bundled with Node.js)
- FFmpeg / ffprobe are not needed yet. They will be needed for integration tests (Issue #11).

### Commands

```bash
npm ci               # install exactly what package-lock.json says
npm run check        # format check + lint + typecheck + unit tests
npm run build        # compile src/ to dist/
npm run test:unit    # tests that need no network and no external tools
npm run test:integration  # tests that need external tools (none yet)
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

### Notes

- TypeScript 7 (native compiler) is used for type checking and building, installed as the alias `typescript7` (`npm:typescript@^7`) and run through `node ./node_modules/typescript7/bin/tsc`. The regular `typescript` dependency stays on 6.x because typescript-eslint needs the JavaScript compiler API, which TypeScript 7 does not provide yet (its peer range is `<6.1.0`). When typescript-eslint supports TypeScript 7, remove the alias and move `typescript` to 7.
- The package is `"private": true` so that it cannot be published by accident. Remove it only as part of the release work (Issue #14).
- Markdown files are excluded from Prettier for now; they are bilingual (English first, then Japanese) and are checked by review.
- CI runs the same checks on Windows, macOS, and Linux for Node 22, 24, and 26, then installs the packed tarball and runs `hwvac --version`.

## 日本語

このプロジェクトは開発前の段階で、ツール類とスタブの CLI だけがあります。

### 必要なもの

- Node.js 22、24、26(2026-11-30 時点で EOL でない LTS。Node 20 は 2026-04-30 に EOL)。`engines` は `>=22`、`.nvmrc` は 22。
- npm(Node.js に同梱)
- FFmpeg / ffprobe は、まだ不要。結合テスト(Issue #11)で必要になる。

### コマンド

```bash
npm ci               # package-lock.json のとおりに導入
npm run check        # フォーマット確認 + lint + 型検査 + 単体テスト
npm run build        # src/ を dist/ にコンパイル
npm run test:unit    # ネットワーク・外部ツールが不要なテスト
npm run test:integration  # 外部ツールが必要なテスト(まだない)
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

### 備考

- 型検査とビルドには TypeScript 7(ネイティブのコンパイラ)を使う。別名 `typescript7`(`npm:typescript@^7`)として導入し、`node ./node_modules/typescript7/bin/tsc` で実行する。通常の `typescript` の依存は 6.x のままにしている。typescript-eslint が、TypeScript 7 にまだない JavaScript のコンパイラ API を必要とするため(peer の範囲は `<6.1.0`)。typescript-eslint が TypeScript 7 に対応したら、別名を外し、`typescript` を 7 にする。
- 誤って公開しないよう、パッケージは `"private": true` にしている。外すのはリリース作業(Issue #14)の一部として行う。
- Markdown は当面 Prettier の対象外。英語を先、日本語を後の併記で、レビューで確認する。
- CI は Windows・macOS・Linux × Node 22・24・26 で同じ確認を行い、さらにパックした tarball をインストールして `hwvac --version` を実行する。
