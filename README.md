# Poetic

コーディングエージェントのために設計された、可読性とパフォーマンスの高い、Web標準フロントエンド。

UI の単位 **stanza** は、HTML・CSS・振る舞いを 1 つの TSX にまとめる。テンプレートはブラウザで定義ごとに 1 回だけ作り、インスタンスはそれを複製して、状態を `data-*` 属性と CSS 変数に書き込む。

静的な HTML に `createRoot()` でルートを作り、`root.mount(App, document.body)` などでスタンザを足す。共有状態は `createStore({ initial, actions })` で作り、使うスタンザが `defineStore()` で読む。文書全体の CSS が読むチャネルの書き込み元は `createRoot({ channels })` で指定する。[起動とストア](RULES.md#9-起動とストア)

スタンザは `.tsx` で `export const X = (): StanzaDefinition => ({ view: html(<div>…</div>), style, connect });` と定義する。道具(`defineState` など)は `poetic` から import して定義関数の中で呼び、マークアップ・CSS・振る舞いは返す欄に書く。親から値や操作を受け取る場合は定義関数の引数に `Props<…>` を指定し、親の JSX で `<Child … />` として配置する。Vite のプラグインはなく、構文の書き換えもない。[スタンザの書き方](RULES.md#3-スタンザの形)

## 構成

| 場所 | 中身 |
|---|---|
| [RULES.md](RULES.md) | スタンザを書く人のための規則 |
| `src/` | ランタイム(`import … from "poetic"`)と JSX のランタイム(`poetic/jsx-runtime`) |
| `examples/` | 例(サイドバー、キー付きの一覧、分割ペイン、設定ダイアログ、ファイルツリー、種類の混ざったタブ、分割エディタ、文書の一覧、リッチテキストの欄、枠と中身、アニメーションの名前、非同期の操作、既存のコードに足す) |
| `notes/` | 決まった設計 [notes/design.md](notes/design.md) 、実害のあるバグと性能の問題 [notes/bugs.md](notes/bugs.md)、懸念と疑問 [notes/concerns.md](notes/concerns.md) |

## 対応ブラウザ

Chrome / Edge 120、Firefox 146、Safari 17.4 以降(使う機能が要る版で決めた下限で、最近 1〜2 年の版より古いものも含む。Chrome / Edge 120 と Safari 17.4 は約 3 年前の版)。下限を決めているのは、Chrome / Edge では CSS の入れ子(120)、Firefox では `@scope`(146)、Safari では `@scope` と `AbortSignal.any`(17.4)で、`createRoot` が必須の機能を調べ、足りなければ分かる例外を投げる。**既知の問題**:Safari 26.0〜26.3 は `@scope` の規則が `<input>` と `<textarea>` に当たらない(26.4 で直った)。`createRoot` の入口の判定では見つけられない。内訳は [RULES.md](RULES.md#対応ブラウザ) と [notes/design.md](notes/design.md) の 11 章。

## 使い方

```bash
pnpm run serve
```

http://127.0.0.1:4310/ で例の一覧が開く。

```bash
pnpm run build
```

`dist/` に静的な HTML・CSS・JS を出力する。型検査は `pnpm run typecheck`、テストは `pnpm test`。

## 別のプロジェクトで使う

npm には公開していないので、GitHub から入れる。コミットを固定して入れる。

```bash
pnpm add github:keroxp/poetic#<コミットの SHA>
```

パッケージは TypeScript のソースのまま(`exports` は `src/*.ts` を指す)なので、Vite のように .ts を変換するバンドラで使う。**Vite 8 以上が必要**(Vitest は Vite 8 の上で動くもの)。Vite のプラグインはない。設定は tsconfig の次の 4 つだけで、Vite 8 は JSX を変換するときに tsconfig の `jsxImportSource` を読む。

```jsonc
// tsconfig.json の compilerOptions
"moduleResolution": "bundler",
"allowImportingTsExtensions": true,
"jsx": "react-jsx",
"jsxImportSource": "poetic"
```

- **React などの TSX と同居するときは、ファイルごとに切り替える。**tsconfig の `jsxImportSource` は既存のもの(`"react"` など)のまま残し、スタンザの `.tsx` の先頭に `/** @jsxImportSource poetic */` と書く。TypeScript の型検査も Vite 8 の変換も、ファイルの先頭のこの指定を tsconfig より優先する。逆に、tsconfig を `"poetic"` にして、React のファイルの側に指定を書いてもよい。指定を書き忘れたファイルは tsconfig の側の型で検査されるので、`class` などの書き方が型エラーになって気づける。
- **Vite 7 以前では動かない。**JSX を esbuild で変換し、ビルドは通るが、ブラウザで `React is not defined` になって画面が真っ白になる(先に止める仕組みはない。`peerDependencies` の `vite: ">=8"` が警告するだけ)。
- 型検査では Poetic のソースも利用側の設定で検査される。`strict` を前提に書いてある。
- `.tsx` は Node の `--test` では読めない(JSX を変換しない)。Node で動かすテストが import するのは `.ts`(`.model.ts` など)にし、スタンザの `.tsx` と分ける。
- テンプレートの検査には `import { checkView } from "poetic/test"` を使う。`checkView(App)` は定義関数を評価し、`connect` を呼ばずに描画の制約を確かめる。[src/check.test.ts](src/check.test.ts) は Vite で例の TSX を読み込み、公開しているスタンザを検査する。
- DOM の要るテスト(`mount` / `createRoot`)は、[src/testing/dom.ts](src/testing/dom.ts)(happy-dom。配布物には入らない)を**最初に import** して書く。これが DOM と開発時の見張り(`DEV`、[src/env.ts](src/env.ts))を用意する。順序の約束と手本は [src/testing/harness.test.ts](src/testing/harness.test.ts)。ランタイムのモジュールとテストの対応は [notes/design.md](notes/design.md) の 14 章。
- テストで作った `mount` / `createRoot` の戻り値は `track(…)` に渡す。`afterEach` で止めて、`<body>` を空にする(`createRoot` は文書に 1 つなので、止め忘れると次のテストが落ちる)。
- スタンザを単体で置くテストは、[src/testing/mount.ts](src/testing/mount.ts) の `mount` を使う。必要に応じてテスト用ルートが作られる。
- 小道具は `host()`、`click` / `fire` / `input`、`flush()`、`deferred()`、`live()`、`captureErrors()`、`assertDev()`。使い方は dom.ts の冒頭に書いてある。
- **happy-dom で再現しない振る舞いは、実際のブラウザで確かめる**(`pnpm run test:browsers`)。CSS の適用(`@scope`、`@layer`、入れ子、`@property` の登録と継承)、行を動かしたときのフォーカス、泡立たないイベントの委譲などが対象。Vitest のブラウザモードで、手元の Chrome と Firefox を webdriverio で操る(入口は [browser-tests/run.ts](browser-tests/run.ts)、設定は [browser-tests/vitest.config.ts](browser-tests/vitest.config.ts))。
  - テストは `browser-tests/*.browser.tsx` に Vitest の `test` と `expect` で書く(手本は [browser-tests/stanza.browser.tsx](browser-tests/stanza.browser.tsx))。`*.test.*` にすると `node --test` が拾う。開発時(`DEV`)で走る。`createRoot` はファイルに 1 つ(ファイルごとに別のページになる)。
  - ブラウザは、この実行だけのフォルダに作るプロファイルで、別のインスタンスとして headless で起動する(ウインドウを出さず、前面も取らない)。普段のプロファイルには触れない。終わったら、途中で止めても、ブラウザとドライバーを止めてフォルダを消す。`vitest` を直接走らせると止まる(片付ける人がいないため)。
  - ドライバー(chromedriver、geckodriver)は、初回にインターネットから一時フォルダへ落ち、次からはそれを使う。geckodriver は手元(127.0.0.1)にだけ開く。
  - Chrome は、利用者の一時フォルダに空のフォルダ(`com.google.Chrome.chrome_chrome_url_fetcher_.*`)を 1 回に 1 つ残す。途中で止めると、chromedriver と Firefox の空のフォルダや 0 バイトのファイルも残る。普段のブラウザも同じ名前を使うので、名前では消さない。
  - `--project=firefox` で選ぶ。`--browser.headless=false` で画面に出す(調べるとき)。
  - Safari は走らせない。別のプロファイルで起動する手段がなく、普段のデータに触れるため。
