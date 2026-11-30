# hw-video-auto-cut (`hwvac`)

> **状態: 開発前(企画段階)。まだ実装されていません。** 以下は目指す姿であり、現時点で動作するものではありません。

OBS などで録画した長時間動画から、変化の少ない区間や無音区間を検出して不要な部分を省き、カット済み動画と確認用の時間情報(JSON レポート)を生成する、クロスプラットフォームの CLI を目指すプロジェクトです。

- 対象: 無音の Live2D 制作記録、声入りの制作動画、ゲーム実況
- 言語: TypeScript(npm で配布)
- 対応 OS: Windows / macOS(正式)、Linux(開発・CI)
- 外部依存: FFmpeg / ffprobe(対応版がなければ自動導入する方針)
- [Auto-Editor](https://github.com/WyattBlue/auto-editor) のソースを基に必要部分を TypeScript へ移植・拡張する方針。利用者に Auto-Editor CLI の導入は求めません。
- 動画はローカルで処理し、クラウドへ送信しません。

## 注意

「動きが少ない・無音」は「不要」と同義ではありません。重要な静止場面や小声を誤って削る可能性があります。初回はプレビュー(`--dry-run`)での確認を推奨する予定です。

## ロードマップ・進捗

作業項目は [Issues](https://github.com/harmowood/hw-video-auto-cut/issues) で管理しています。

## ドキュメント

- [CONTRIBUTING.md](CONTRIBUTING.md): 貢献方法
- [AGENTS.md](AGENTS.md): AI エージェント向け共通ルール
- [SECURITY.md](SECURITY.md): 脆弱性の報告
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): 第三者コード・依存物の由来とライセンス
- [CHANGELOG.md](CHANGELOG.md): 変更履歴

## ライセンス

[MIT](LICENSE)。移植元・依存物のライセンスは `THIRD_PARTY_NOTICES.md` を参照してください。
