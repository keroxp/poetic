# Poetic

コーディングエージェントのために設計された、可読性とパフォーマンスの高い、Web標準フロントエンド。

UI の単位 **stanza** は、HTML・CSS・振る舞いを 1 つの TSX にまとめる。Vite のプラグインがビルドで静的な HTML と CSS にし、ブラウザでは状態を `data-*` 属性と CSS 変数に書き込む小さなランタイムだけが動く。

スタンザは `.stanza.tsx` に戻り値 `void` の関数として宣言する。必要な道具を `poetic` から import し、`html(…)` でマークアップを登録する。親から値や操作を受け取る場合は引数に `Props<…>` を指定し、親の JSX で `<Child … />` として配置する。[スタンザの書き方](RULES.md#3-スタンザの形)

## 構成

| 場所 | 中身 |
|---|---|
| [RULES.md](RULES.md) | スタンザを書く人のための規則 |
| `src/` | ランタイムと Vite のプラグイン(`import … from "poetic"`) |
| `examples/` | 例(サイドバー、キー付きの一覧、分割ペイン、設定ダイアログ、ファイルツリー、種類の混ざったタブ、分割エディタ、文書の一覧、リッチテキストの欄、枠と中身) |
| `experiments/porting/` | AI に既存のサンプルを移植させたテストの記録 |
| `notes/` | 設計のノート。未決は [notes/stanza/open-questions.md](notes/stanza/open-questions.md)、経緯は [notes/stanza/log.md](notes/stanza/log.md)([notes/README.md](notes/README.md)) |

## 使い方

```bash
npm run serve
```

http://127.0.0.1:4310/ で例の一覧が開く。

```bash
npm run build
```

`dist/` に静的な HTML・CSS・JS を出力する。型検査は `npm run typecheck`、テストは `npm test`。
