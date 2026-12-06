# Poetic

コーディングエージェントのために設計された、可読性とパフォーマンスの高い、Web標準フロントエンド。

UI の単位 **stanza** は、HTML・CSS・振る舞いを 1 つの TSX にまとめる。テンプレートはブラウザで定義ごとに 1 回だけ作り、インスタンスはそれを複製して、状態を `data-*` 属性と CSS 変数に書き込む。文書は静的な `index.html` のままで、フォリオ(folio。ルートスタンザ。`folio(…)` で定義し、`createRoot(document.body, App)` で起動するシングルトン)の根の直下と `<Attach to>`、または既存のコードの `mount()` でスタンザを足していく。それ以外の DOM は管理しないので、全体を書き直さずに導入できる。

スタンザは `.stanza.tsx` で `export const X = stanza(({ useState }) => ({ view: html(<div>…</div>), style, connect }))` と定義する。道具は定義関数の引数で受け取り、マークアップ・CSS・振る舞いは返す欄に書く。親から値や操作を受け取る場合は第 2 引数に `Props<…>` を指定し、親の JSX で `<Child … />` として配置する。Vite のプラグインは構文を書き換えない。[スタンザの書き方](RULES.md#3-スタンザの形)

## 構成

| 場所 | 中身 |
|---|---|
| [RULES.md](RULES.md) | スタンザを書く人のための規則 |
| `src/` | ランタイムと Vite のプラグイン(`import … from "poetic"`) |
| `examples/` | 例(サイドバー、キー付きの一覧、分割ペイン、設定ダイアログ、ファイルツリー、種類の混ざったタブ、分割エディタ、文書の一覧、リッチテキストの欄、枠と中身、アニメーションの名前、非同期の操作、既存のコードに足す) |
| `experiments/porting/` | AI に既存のサンプルを移植させたテストの記録(`<html>` を書くページの形のままで、今の規則では動かない) |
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
