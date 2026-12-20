# Poetic の書き方

Poetic では、UI の単位 **stanza** を、HTML・CSS・振る舞いを 1 つの TSX にまとめて書く。定義関数が `{ view, style, connect }` を返し、ランタイムがブラウザで**定義ごとに 1 回だけ**テンプレートと CSS に描く。インスタンスはテンプレートを複製して置き、その後は状態を data-* 属性と CSS 変数に書き込むだけである。文書は静的な `index.html` のままで、`createRoot()` が文書に一つのルートを作り、`mount()` が既存の要素にスタンザを足す。それ以外の DOM は管理しない。Vite のプラグインはなく、構文の書き換えもビルド時の評価もしない(JSX は tsconfig の `jsxImportSource: "poetic"` で、標準の変換のまま動く)。

この文書は、スタンザを書く人のための規則をまとめたもの。ライブラリは `src/`(`import … from "poetic"`)。

## 対応ブラウザ

**Chrome / Edge 120、Firefox 146、Safari 17.4 以降**(使う機能の対応版の最大で決めた下限で、最近 1〜2 年の版より古いものも含む。Chrome / Edge 120 と Safari 17.4 は約 3 年前の版)。Chrome / Edge は CSS の入れ子(120。`@scope` は 118。型セレクタで始まる入れ子は 120 から)、Firefox は `@scope`(146)、Safari は `@scope` と `AbortSignal.any`(どちらも 17.4)が決める。`@layer`、`@property`、`adoptedStyleSheets` などは、どのブラウザでもこれより古い。**既知の問題**:Safari 26.0〜26.3 は `@scope` の規則が `<input>` と `<textarea>` に当たらない(26.4 で直った)。`createRoot` の入口の判定では見つけられないので、その版を対象にするなら、入力欄の見た目に注意する。`createRoot` は必須の機能を調べ、足りなければ使えない機能と下限を書いた例外を投げる。`moveBefore`(一覧の並べ替え)、`popover`、`command` / `commandfor` はなくても動く(あれば使い、なければ代わりの手に落ちる)ので、調べない。根拠は [notes/design.md](notes/design.md) の 11 章。

---

## 1. 守るべき不変条件

1. **JS は DOM の構造を作らない。**構造はすべて `view` に書き、ランタイムが定義ごとに 1 回だけテンプレートにする。`createElement`、`innerHTML`、`append` で要素を作ってはいけない。
2. **表示は状態だけで決まる。**状態はスタンザの中(`defineState`)にあり、DOM は書き込むだけの写しである。DOM から状態を読み戻さない。
3. **見た目は CSS が決める。**JS は `style` を直接書かない。状態はチャネル(data-* と CSS 変数)を通して CSS に渡す。
4. **DOM を書くのはランタイムだけ。**属性・テキスト・構造・スタイルは、状態からランタイムが描く。`connect` と `defineHandler` の関数が要素に対してしてよいのは、聞く(イベント)・測る(位置や大きさを読む)・ブラウザが持つ状態(フォーカス、選択、フォームの値、`<dialog>` の開閉、ポインタの捕捉)を動かすことだけ。`use(refs)` が生の要素ではなく取っ手を返すのはこのため(8 章)。開発中は、描き直し以外の DOM の変化をランタイムが見つけて知らせる。

---

## 2. ファイル

| ファイル | 中身 |
|---|---|
| `xxx.tsx` | スタンザ。1 ファイルに複数置いてよい |
| `app.tsx` | 画面全体をまとめるスタンザ。入口のスクリプトで `createRoot().mount(App, document.body)` と置く (9 章) |
| `xxx.model.ts` | 状態の型、初期値、遷移(`(state, ...args) => state` の純粋な関数)。DOM を知らない |
| `xxx.channel.ts` | スタンザの CSS が共有するチャネルの定義 |
| `xxx.store.ts` | 初期値と遷移を持ち、スタンザが `defineStore` で読むストア (9 章) |
| `index.html` | 静的な HTML。見出しや説明など振る舞いのない部分は手で書き、スタンザの置き場所(`<div id="…">`)を用意する。`<html>` は JSX に書かない |

- **`.tsx` は スタンザだけ。**JSX を書くのはこのファイルで、種類を表す接尾辞は付けない。
- **`.ts` には役割を `.` で付ける**(`.model` / `.channel` / `.store`)。JSX を持たないので、Node の `--test` からそのまま読める。

ファイルの最上位に置いてよいのは、import、チャネルの定義、スタンザの定義、純粋な補助関数だけ。最上位で DOM、`window`、`localStorage` に触ってはいけない(定義関数が動く前に副作用が起きると、置く順番や既存のコードとの関係が読めなくなるため)。

---

## 3. スタンザの形

```tsx
import { html, css, defineRef, type Props, type StanzaDefinition } from "poetic";
import { themeChannel } from "./theme.channel.ts";

export const ThemeSwitch = (props: Props<{
  dark: boolean;
  toggle: () => void;
}>): StanzaDefinition => {
  const button = defineRef("button");

  return {
    view: html(
      <div class="theme-switch">
        <button type="button" aria-pressed={props.bind.dark} onclick={props.toggle} ref={button}>暗くする</button>
      </div>
    ),
    style: css`
      :scope { display: flex; }
      ${themeChannel.is("mode", "dark")} button { background: #111; color: #eee; }
    `,
    connect: ({ use, signal }) => {
      use(button).addEventListener("focus", () => { /* … */ }, { signal });
    },
  };
};
```

- `.tsx` で `export const X = (): StanzaDefinition => { … };` と書く。定義関数は中で道具(`defineState`、`defineRef`、`defineEach`、`defineDerived`、`defineInitial`、`defineTask`、`defineName`、`defineStore`、`defineCommand`、`defineContext`、`defineHandler`。`poetic` から import する。4 章)を呼び、`{ view, style, connect }` を返す。`view` だけが必須。他のファイルから配置するものは export する。
- 置き場所から値や操作を受け取る場合は、定義関数の引数を `props: Props<…>` とする。受け取るものがなければ引数を書かない。props を受け取るかは定義関数の引数の数(`length`)で決まるので、既定値つきの引数や残余引数(`(props = …) =>`、`(...args) =>`)にしない(受け取らない定義になる)。定義は `<X />` として配置する。
- 返す欄:`view` は `html(<div>…</div>)` で包んだマークアップ(5 章)、`style` は `` css`…` `` で作ったスタイル(6 章)、`connect` はブラウザでの処理(8 章)。ほかの欄を返すと例外になる。文書のチャネルの書き込み元は `createRoot({ channels })` で指定する。
- **`view` は定義の時点で確定する。**JSX は定義関数の中で 1 回だけ評価され、その木からランタイムが 1 回だけテンプレートを描き、インスタンスはそれを複製する。描画のたびに作り直す関数ではない。`html(…)` は受け取った木をそのまま返すだけの包みで、`view` 欄に渡す印(`` css`…` `` と同じ)。包まずに JSX を書くと型エラーになる。
- スタンザの ID は、`createRoot` と `mount` で出会った順にランタイムが振る。ID を自分で書かない。ID を localStorage のキーなどに使わない。
- **定義関数は、初めて使われるときに 1 回だけ動く**(モジュールを読み終えた後。そのため `view` の中で、後ろで定義したスタンザや自分自身を置ける)。React の関数コンポーネントのように描画のたびに動くのではない。定義関数の中では宣言だけを行い、DOM には触らない。インスタンスごとの初期化は `connect` に書く。DOM イベントを受ける関数は `defineHandler` で宣言できる。
- 定義関数は同期関数にし、道具は定義関数の中で return する前に呼ぶ。定義関数の外(モジュールの最上位、`connect` の中、return した後)で呼ぶと例外。道具は、いま動いている定義関数に宣言する(React のフックと同じく、呼び出しの文脈で持ち主が決まる)。そのため、定義関数の中で別の定義が動いている間(`defOf` など)に、その定義の中で作った関数を呼ぶと、例外にならずに外側の定義に宣言される。道具は定義関数の本体で直接呼ぶ。

---

## 4. 道具

### 4.1 名前の規則

- **道具は `poetic` から import し、定義関数の中で呼ぶ**:`defineState`、`defineRef`、`defineEach`、`defineDerived`、`defineInitial`、`defineTask`、`defineName`、`defineStore`、`defineCommand`、`defineContext`、`defineHandler`。`defineName` は名前の文字列を返す。`defineHandler` は JSX のイベント専用のハンドルを返す。
  - **`define*` は、定義に欄を 1 つ設けて、その名前(ハンドル)を返す。**値ではない。定義ごとに 1 回だけ動き(インスタンスごとではない)、値はインスタンスごとに `connect` やイベントハンドラの `use(x)` で引く。定義して(define)、使う(use)。`defineStore` はストアを作るのではなく(作るのは `createStore`)、提供されたストアを読む欄を定義する。
  - **`create*` との違い。**`create*`(`createStore`、`createChannel`、`createCommand`、`createContext`、`createRoot`)は呼んだ時点で値を作る。`define*` は定義に欄を設けるだけ。
  - **React のフックではない。**定義のときに 1 回だけ動く宣言で、`const` に代入して使う。定義関数の外(`connect` の中など)で呼ぶと例外になる。
  - 道具を組み合わせた自分の関数を作ってよい(定義関数の中から同期的に呼ぶ)。名前は道具と同じく `define*` にする(`defineDraft()`)。
- **大文字で始まる名前は、スタンザだけ**(`const Sidebar = …`、`const App = …`)。JSX で `<Sidebar />` と置けるのも大文字の名前だから。契約を作る関数は小文字の `create*`(`createChannel`、`createStore`)、作った契約は小文字の変数(`sidebarChannel`、`editorStore`)に入れる。`poetic` が出す `Island` / `Slot` は JSX の要素として書く部品なので大文字。
- **登録は返す欄で書く**:マークアップは `view`、スタイルは `style`、振る舞いは `connect`。欄は 1 つずつで、何度も呼ぶ登録の関数はない。

### 4.2 一覧

| 道具 | 書き方 | 意味 |
|---|---|---|
| `defineState` | `const [state, actions] = defineState(initial, { name: fn })` | 状態と、それを変えるアクションを組で宣言する。`fn` は `(state, ...args) => 新しい state` の純粋な関数。状態を変えられるのはアクションだけ |
| `defineRef` | `const button = defineRef("button")` | マークアップの要素への参照を 1 つ宣言する。引数はタグ名の文字列。名前は宣言の順に振られる。`use(button)` は生の要素ではなく取っ手を返す(8 章)。`defineRef(Island)` は島への参照で、`use(body)` は生の要素(8 章) |
| `props` | `const Title = (props: Props<{ title: string }>): StanzaDefinition => { … };` | 定義関数の引数で、置き場所の属性から受け取る依存を宣言する(8 章) |
| `defineEach` | `const rows = defineEach(state, st => items, item => item.id)` | 状態から一覧の項目を作る。第 3 引数はキー(5 章)。`use(rows)` で行の要素を引く(8 章)。受け取った props からも一覧を作れる(`defineEach(props, p => p.rows, r => r.id)`) |
| `defineTask` | `const save = defineTask(async (arg, { signal }) => …, { mode, done })` | 非同期の操作を宣言する(下の「非同期の操作」)。`onclick={save.run}`、状態は `save.bind.pending` / `save.bind.error` |
| `defineStore` | `const editor = defineStore(editorStore)` | 共有ストアを読む(9 章)。`editor.bind.x` で束縛し、`editor.actions.save` で操作する。`defineEach` / `defineDerived` の元にもできる。`use(editor)` で `get` / `subscribe` / `actions` |
| `defineDerived` | `const view = defineDerived(state, st => ({ … }))` | 状態から計算した値を宣言する。`view.bind.x` で束縛する(5 章)。受け取った props からも計算できる(`defineDerived(props, …)`)。`use(view)` で `get` と `subscribe`(描き直した後、浅く比べて変わったときに呼ばれる) |
| `defineInitial` | `const title = defineInitial(props, p => p.title)` | フォームの欄の初期値を宣言する。`<input value={title} />`、`checked={…}`、`<option selected={…}>`、`<textarea>{title}</textarea>` にそのまま書く。要素を置いたときに 1 回だけ入れ、後は追わない(8 章「フォームの値」)。元は状態・props・ストアか、`defineEach` の一覧(行ごとの初期値。その `rows.map(…)` の中にだけ書ける) |
| `defineCommand` | `const bold = defineCommand(boldCommand)` | 命令(`createCommand` の契約)を送る・受ける欄を定義する(8 章「島へ命令を送る」)。送るのは `onclick={bold.send}`(引数があれば `.with(…)`)か `use(bold).send()`、受けるのは `connect` の `use(bold).handle(fn, { signal })` |
| `defineContext` | `const lib = defineContext(libraryContext)` | 静的な依存(`createContext` の契約)を読む欄を定義する(8 章「依存」)。値は `createRoot({ context })` や `mount(…, { context })`、既定値からマウント時に 1 回だけ解決され、再描画は起こさない。`use(lib)` で実体を引き、関数の欄は `onclick={lib.open.with(…)}` のように直接書ける |
| `defineHandler` | `const open = defineHandler<MouseEvent>(({ use }, event) => …)` | DOM イベントを受け取る。宣言したスタンザの `onclick={open}` などに書く(5 章) |
| `defineName` | `const spin = defineName("spin")` | 大域の名前(`@keyframes`、`@property`、`@font-face`)に使う、ほかのスタンザと重ならない名前の文字列を返す(6 章)。ハンドルではない |

返す欄:

| 欄 | 書き方 | 意味 |
|---|---|---|
| `view` | `view: html(<div>…</div>)` | マークアップ(5 章)。必須。`html` は `poetic` から import する、何もしない包み |
| `style` | `` style: css`…` `` | CSS。自分の領域にだけ効く(6 章)。`css` は `poetic` から import するタグ関数。島の中身に向けた `` css.island`…` `` と並べるときは配列(`` style: [css`…`, css.island`…`] ``、8 章) |
| `connect` | `connect: ({ use, signal, unsafeElement }) => { … }` | ブラウザでの命令的な処理(8 章) |

- **状態とアクションは必ず組で宣言する。**アクションのない状態は定数で、アクションは状態なしに作れない。
- **単数か複数か**:アクションは 1 つの状態に対する遷移の集まりなので、まとめて宣言する。ref は要素ごとに型が違うので、1 つずつ宣言する。
- **モデルのファイルは、遷移を `actions` としてまとめて export する**(`export const actions = { toggle, resize, … }`)。スタンザは `defineState(model.initial, model.actions)` と書く。モデルを作るほどでない小さいスタンザは、その場で遷移を書く(`defineState({ recording: false }, { start: () => ({ recording: true }) })`)。

書く順序:ハンドル(`defineStore` → `defineCommand` → `defineState` → `defineTask` → `defineDerived` → `defineInitial` → `defineRef` → `defineEach` → `defineName` → `defineHandler`)→ `return { view, style, connect }`。

### 4.3 非同期の操作:`defineTask`

アクションは純粋な同期関数のままにし、保存・読み込み・IPC などの非同期の処理は `defineTask` で宣言する。結果は `done` のアクションで状態に入れる。

```tsx
const [state, actions] = defineState({ doc: null as Doc | null }, { loaded: (st, doc: Doc) => ({ ...st, doc }) });
const load = defineTask(async (id: string, { signal }) => fetchDoc(id, signal), { mode: "replace", done: actions.loaded });

view: html(
  <>
    <button type="button" onclick={load.run.with(row.bind.id)}>開く</button>
    <p hidden={load.bind.pending.not()}>読み込み中…</p>
    <p hidden={load.bind.error.is(null)}>{load.bind.error}</p>
  </>
),
```

- `fn(arg, { signal })` は非同期の処理だけを書く。状態は書かない(読めもしない)。必要な値は引数で渡す(`save.run.with({ id: state.bind.id, text: state.bind.text })`)。
- `done` に成功したときの結果を、`fail` に失敗の知らせ(文字列)を受け取る操作を渡す。自分のアクションか、受け取った関数(`.with` なし)。
- `task.bind.pending`(実行中か)と `task.bind.error`(最後の失敗の知らせ、成功したら `null`)を束縛で読む。
- 実行中にもう一度呼ばれたとき(`mode`、既定は `replace`):
  - `replace`:前の実行の `signal` を中断し、結果を捨てて新しく始める。検索や文書の読み込み。
  - `queue`:前の実行が終わってから順に行う。保存。
  - `drop`:新しい呼び出しを捨てる。二重送信の防止。
- スタンザが外れたら `signal` が中断され、結果は捨てられる。
- `connect` では `use(task)` で `run(arg)`(終わったら解決する Promise)、`get`、`subscribe` を受け取る。

### 4.4 ハンドルの 2 つの顔

ハンドルは、定義関数の中では**宣言**として、`use` した後は**実体**として使う。

| ハンドル | 宣言として(`view` の中など) | 実体として(`use(handle)` の戻り値) |
|---|---|---|
| `state` | `state.bind.open`(属性の値に書く) | `get()`、`subscribe(fn, { signal })`。読むだけで、`set` はない。`subscribe` は登録したときには呼ばれないので、今の値が要るなら `get()` で読む |
| `actions` | `actions.toggle`(`onclick` などに書く) | `toggle()`、`resize(320)`(呼び出し) |
| `button`(`defineRef`) | `ref={button}`(タグ名が一致する要素にだけ書ける。違えば型エラー) | 要素の取っ手(生の要素ではない。8 章) |
| `rows`(`defineEach`) | `rows.map(row => …)` | `element(key)`、`ref(key, rename)`、`keyOf(event, rename?)` |
| `save`(`defineTask`) | `save.run`、`save.run.with(…)`(`onclick` などに書く)、`save.bind.pending` / `save.bind.error` | `run(arg)`(終わったら解決する Promise)、`get()`、`subscribe(fn, { signal })` |
| `view`(`defineDerived`) | `view.bind.x` | `get()`、`subscribe(fn, { signal })` |
| `title`(`defineInitial`) | `value={title}`、`checked={…}`、`selected={…}`、`<textarea>{title}</textarea>` | `get()`(いまの元から計算し直した値。欄に入っている値ではない)。行ごとなら `get(key)` |
| `editor`(`defineStore`) | `editor.bind.x`、`editor.actions.save` | `get()`、`subscribe(fn, { signal })`、`actions` |
| `bold`(`defineCommand`) | `bold.send`、`bold.send.with(…)`(`onclick` などに書く) | `send(arg)`、`handle(fn, { signal })` |
| `lib`(`defineContext`) | `lib.open`、`lib.open.with(…)`(`onclick` などに書く) | マウント時に解決された値そのもの |
| `props` | `props.bind.title`(値の束縛)、`props.select`(受け取った操作) | 親から渡された値 |

`use` は `connect` と `defineHandler` のコールバックの第 1 引数で受け取る。定義関数の中で `state.get()` のような実体の操作はできない。

---

## 5. マークアップ(`view`)

`import { checkView } from "poetic/test"` で取り込んだ `checkView(App)` は、DOM を作らずにテンプレートを描き、違反があれば例外を投げる。`view` の根は要素 1 つ、テキストの束縛と `rows.map(…)` はそれぞれ親要素のただ 1 つの子にする。この 3 件の例外には定義関数の名前と、開発用 JSX 変換から位置を取得できれば根または親のファイル名・行・列が付く。

- JSX は**正しい TSX**で書く。属性名は HTML のまま(`class`、`for`、`tabindex`、`readonly`、`aria-*`)。
- **書ける属性は、要素ごとの許可の一覧で決まる**([src/dom-names.ts](src/dom-names.ts))。どの要素にも書ける属性(`id`、`class`、`title`、`hidden`、`tabindex`、`role` など)と、要素ごとの属性(`<a>` の `href`、`<input>` の `type` / `value`)だけが型を通る。書き間違い(`clas`)、要素に合わない属性(`<div href>`)、React の名前(`className`、`htmlFor`、`readOnly`、`tabIndex`)は型エラー。React の名前は実行時も例外。
  - `data-*` と `aria-*`(ハイフンを含む名前)は、TypeScript の JSX が照合しないので、どれでも書ける。
  - SVG と MathML、カスタム要素(`<x-foo>`)は要素ごとの一覧がないので、属性の名前は照合しない(React の名前と `style` は書けない)。
  - 一覧にない正しい HTML の属性を見つけたら、`dom-names.ts` に足す。
- 通常の属性には文字列・数値・真偽値とその束縛を書ける。定数でも束縛でも `null` / `undefined` なら属性を外す。`<input min={props.bind.doc.bind.min} />` で `doc` や `min` がなければ属性は付かず、0 なら `min="0"` になる。空文字は属性を残す。フォームの初期値は 8 章を参照。
  - オブジェクトは子に `<Editor doc={state.bind.doc} />` と渡す。子の `props.bind.doc` はオブジェクト全体への束縛で、属性には書けない。欄を読むたびに `.bind` を挟む(`props.bind.doc.bind.id`)。`props.bind.doc.id` とは書けない。
- `href`、`src`、`action` などの URL 属性は、描くときも実行中も属性名に応じて検査する。相対 URL と `http:`・`https:` を使え、リンク先には `mailto:`・`tel:` も使える。`data:` は `<img>` の `src` と画像候補(`srcset`、`imagesrcset`)で画像を指定する場合に使える。許可されない値の属性は省かれる。
- **`style` 属性は書けない。**見た目は `style` 欄に、値はチャネルで渡す。
- **`<style>` と `<script>` の中身は書けない**(テキストも束縛も描画エラー)。中身は HTML のエスケープが効かない生のテキストで、値を束縛すると閉じタグで要素を抜けられる。見た目は `style` 欄に、変わる値はチャネルで CSS 変数に、振る舞いは `connect` に書く。中身のない `<script src>` は書ける。
- **イベント**:`onclick={actions.toggle}` のように引数なしの操作、または `defineHandler` で宣言したハンドラを書く。**引数の要る操作はそのままでは書けない**(`onclick={actions.resize}` は型エラー)。引数が 1 つで、その値が束縛にあるなら `.with(…)` で渡す:`onclick={actions.select.with(row.bind.id)}`。値はイベントのときに引く。**複数の値の要る操作は、名前付きの 1 つの値で受け取る**:`onclick={actions.open.with({ id: row.bind.id, mode: "pin" })}` と書き、操作は `open: (st, { id, mode }) => …`。欄ごとに束縛か定数(文字列・数値・真偽値・`null`)を書け、型は操作の引数の欄で縛られる。置き場所で受け取った関数(`props`)も同じように書ける:`onclick={props.select.with(props.bind.path)}`。入力の値、現在時刻、乱数などは `defineHandler` や `connect` の中で読み、操作に渡す。操作を分ける(`open` と `openPinned`)必要はない。イベント名は `on` + DOM のイベント名そのまま(小文字:`onclick`、`ondblclick`、`onkeydown`、`onpointerdown`、`onfocusin`)。DOM の `onclick` プロパティと同じ名前だが、値は文字列ではなく操作かハンドラのハンドルで、文字列(`onclick="alert(1)"`)は例外になる。書き方は 1 つのイベントに 1 つで、一覧(`dom-names.ts` の `EVENTS`)にない名前(`onclik`)は実行時の例外(型は HTML 要素の属性なら型エラー。SVG とカスタム要素の書き間違いは実行時だけ)。React の書き方(`onClick`、`onKeyDown`、`onDoubleClick`)や大文字小文字の混在(`onCLICK`、`oNclick`)は実行時の例外で、小文字の名前を案内する(型で止まるのは `on` の直後が大文字の名前。SVG とカスタム要素の `oNclick` のような混在は実行時だけ)。`Island` には `on` で始まる属性を一切書けない。泡立たないイベント(`onfocus`、`onblur`、`onmouseenter` など)も書ける(ランタイムが捕獲段階で受ける)。
- **DOM イベントの情報が要るときは `defineHandler` を使う。** 行のスタンザでクリック回数を読み、親にその行の ID と固定するかどうかを渡す例。

```tsx
import { defineHandler, html, type Props, type StanzaDefinition } from "poetic";

export const NoteRow = (props: Props<{
  note: { id: string; title: string };
  open(id: string, pinned: boolean): void;
}>): StanzaDefinition => {
  const open = defineHandler<MouseEvent>(({ use }, event) => {
    const p = use(props);
    p.open(p.note.id, event.detail >= 2);
  });
  return { view: html(<button onclick={open}>{props.bind.note.bind.title}</button>) };
};
```

  - 関数はイベントの配達時に呼ばれる。`use` はそのインスタンスの現在の props、状態、ストア、取っ手を引く。`signal` はスタンザが止まると中断される。定義関数の変数は全インスタンスで共有されるため、行ごとの状態は `defineState` などに置く。
  - `onkeydown` なら `KeyboardEvent`、`ondrop` なら `DragEvent` を指定できる。型を省略すると既定は `Event`。JSX は対応する DOM イベントを受け取れるか検査する。[サイドバーの例](examples/sidebar/sidebar.tsx)では左右キーだけ `preventDefault()` して幅を変える。
  - 第 2 引数は元の DOM イベント。`currentTarget` は委譲先のマウント要素。宣言した要素は `use(ref)`、一覧のキーは `use(rows).keyOf(event)` で引ける。`preventDefault()` と `stopPropagation()` は `await` より前に呼ぶ。`stopPropagation()` は外側の宣言への配達も止める。委譲先に届く前に実行済みのリスナーには効かない。
  - ハンドラは自分の JSX のイベントにだけ書く。関数を JSX に直接書いたり、ハンドラを子に渡したり、`.with(…)` や `use(open)` で呼んだりはできない。単純な通知には `props.toggle` や `actions.select.with(row.bind.id)`、別のスタンザへの命令には `defineCommand`、文書全体の購読や後片付けには `connect` を使う。
- **イベントの扱いを固定するには、操作かハンドラに `.on(…)` を付ける。**

```tsx
const [state, actions] = defineState(…);
const submit = actions.save.on({ prevent: true });    // 操作の前に preventDefault(フォームの遷移を止める)
const pick = actions.select.on({ bubble: true });      // 外側の同じ種類の宣言にも配る
view: html(<div>
  <form onsubmit={submit}>…</form>
  <li onclick={pick.with(row.bind.id)}>…</li>
</div>)
```

  - `prevent` と `bubble` だけを書ける(真偽値)。操作では `.with(…)` と順を問わず組める。同じ操作に 2 回 `.on` は書けない。
  - **同じ種類のイベントを入れ子で宣言したら、既定ではいちばん内側の宣言だけが動く**(行の `onclick` と、その中のボタンの `onclick` なら、ボタンを押すとボタンだけ)。内側に `bubble: true` を付けると、外側の宣言にも配る。DOM の泡立ちそのもの(`connect` で付けたリスナー)は止めない。
  - 扱いは宣言した要素で効く。`.on` を付けた操作は子の props に渡せない(描画エラー。子の側で `.on` する)。
- **委譲は `mount` の置き場所に付く。**置き場所の外の祖先が `stopPropagation` しても、宣言したイベントは動く。Shadow DOM の中に `mount` しても動く。`connect` で要素に付けたリスナーは、委譲より先に動く。
- **島の中のライブラリが処理済みにした(`preventDefault` した)イベントは、島の外の宣言に配らない。**CodeMirror が Enter や ⌘S を処理したとき、島の祖先の `onkeydown` は動かない。処理済みでないイベント(`focusin` など)は今まで通り届く。島の外では、`connect` が `preventDefault` したイベントにも宣言したイベントが動く。
- **参照**:`ref={button}`。`defineRef("button")` で宣言したものは `<button>` にしか付けられない(型エラー)。
- **束縛**:`aria-pressed={state.bind.open}` のように、状態のキーを属性に結び付ける。`aria-*` と `data-*` は `"true"` / `"false"`、それ以外の真偽値は属性の有無になる(`hidden={state.bind.closed}`)。
  - **属性の有無や `"true"` だけを出したいとき**:CSS が `[data-active]` や `[aria-invalid="true"]` を見るなら、真偽値の束縛に `.when(…)` を付ける:`data-active={flag.when("")}`(`true` なら `""`、`false` なら `null` で属性を外す)、`aria-invalid={invalid.when("true")}`(`true` なら `"true"`、`false` なら `null`)、`aria-label={open.when("隠す", "表示")}`。
- **比べる・反転する・軽く変換する**:束縛は値ではないので、`===` や `!` は使えない(`===` は型エラー。`!x.bind.a` は型では止まらず、いつも `false` になる)。文字列や数値にもできない(`` `${x.bind.a}` ``、`"件数: " + x.bind.n` は実行時に例外。テキストは `<span>{x.bind.a}</span>` と要素のただ 1 つの子に書き、組み合わせた文字列は `defineDerived` か `.map(…)` で作る)。`x.bind.kind.is("doc")` で等しいか(相手に束縛も渡せる。`<li data-active={row.bind.id.is(state.bind.current)}>` は選択の印で、`current` が変わると、前と後の値の 2 行だけを描き直す)、`x.bind.active.not()` で反転した真偽値の束縛になる。単一の束縛の値に対する 1 行の変換には `x.bind.ratio.map(r => Math.round(r * 100))` や `flag.when("A", "B")`(第 2 引数の既定は `null`)を使える。属性、テキスト、条件のどこにでも書ける(`hidden={item.bind.active.not()}`)。複数の値を合わせる計算は `defineDerived` を使う。外から渡す値(`LiveValue`)の `get` は、変わったら新しいオブジェクト(配列)を返す約束にする(同じオブジェクトを書き換えて返すと、変わった欄が見つからず描かれない。可変の既存ストアは、知らせるときに浅い写しを返す)。`is` の引数は束縛の型で縛られる(`"pdf"` のような範囲外の値は型エラー)。
- **条件で出し入れする**:`<ul present={state.bind.open}>…</ul>` と書くと、条件が true の間だけ要素を DOM ごと置く。スタンザにも書ける(`<Panel present={state.bind.open} />`)。DOM ごと出し入れする書き方はこれだけ。
  - 2 つのうち 1 つを置くなら、条件と反転した条件を並べる:`<ImageView present={item.bind.kind.is("image")} />` と `<DocView present={item.bind.kind.is("image").not()} />`。種類が 3 つ以上なら `.is(…)` を並べる。
  - 値は束縛か、`.is(…)` / `.not()` を付けた束縛。真偽値の定数も書ける(`false` なら置かない)。
  - **値があるときだけ置き、子に null なしで渡すなら、束縛の `.present(…)`**:`{cur.bind.doc.present(doc => <DocEditor doc={doc} />)}`。値が `null` / `undefined` でない間だけ、関数が返した要素かスタンザを置く(`0`、`""`、`false` では外さない)。関数の引数は同じ場所を指す束縛で、型から `null` / `undefined` を外してある。子は `Props<{ doc: Doc }>` で受けられ、`?.` や `??` が要らない。関数は定義のときに 1 回だけ呼ばれる。返せるのは要素かスタンザ 1 つで、`present` 属性とは重ねられない。値がないときの表示は `present={cur.bind.doc.is(null)}` で並べる。
  - **`{state.bind.open && <ul>…</ul>}` や三項演算子で書いてはいけない。**束縛はオブジェクトなので常に真になり、型でも実行時でも止まらずに、いつも置かれる。
  - 外すと、中のスタンザのインスタンスは捨てられる。置き直すと初期状態から。
  - 見せる/隠すだけなら、CSS か `hidden={…}` で書く(DOM と状態が残る)。
- **テキストの束縛**:`<span>{state.bind.x}</span>`。束縛は**要素のただ 1 つの子**にする(他のテキストや要素と並べると描画エラー)。
- **一覧**:`defineEach` で宣言し、`<ul>{rows.map(row => <li>…</li>)}</ul>` と書く。
  - `rows.map(…)` は要素のただ 1 つの子にする。行は根の要素を 1 つにする。
  - 1 つの `defineEach` の `map` は 1 か所にだけ書く(2 か所目は例外)。同じ一覧を 2 か所に描くときは、同じ元とキーで `defineEach` を 2 つ宣言する。
  - 行の中では `row.bind.x` で項目に束縛する。項目全体は `row.value` で束縛する。どちらもその `map` の中で使う。
  - 行はキーで使い回される。並べ替えても同じ要素が動くので、フォーカスや入力中の値が残る。動かすのは相対順が変わった行だけで、削除や追加だけなら残る行は動かない。フォーカスか文書の選択範囲を持つ行は動かさず、周りの行を動かす。それでも動いた行の中の選択範囲は、フォーカスを奪わない範囲で戻す。編集領域(contenteditable や島の中のエディタ)の選択は、フォーカスがその編集領域にあればすぐに、外にあれば次にその編集領域がフォーカスを受けたときに一度だけ戻す(その前に中身が変わったり、中の別の位置が選ばれたりしていたら戻さない)。新しいキーの行だけテンプレートを複製する。
  - 項目には、行に写す値をすべて入れる(選択中か、星付きかなど)。行の見た目は `data-*` に束縛して CSS で決める。行ごとに要素を出し入れしない(名前の変更中の入力欄も、最初から置いて CSS で出し分ける)。
  - 行の根にはスタンザを置ける(`rows.map(() => <X />)`。8 章の attach)。
  - **行の中の一覧は `row.each(項目を作る関数, キー)` で宣言し、その行の `map` の中に描く**:`groups.map(g => <section><h2>{g.bind.title}</h2><ul>{g.each(g => g.items, i => i.id).map(i => <li>{i.bind.label}<small>{g.bind.title}</small></li>)}</ul></section>)`。項目を作る関数は外側の行の項目を受け取る。内側の行からも、外側の行(`g.bind.x`)と状態を束縛でき、操作の引数にも渡せる。何段でも入れ子にできる。
    - 内側のキーは、外側の行の中で一意ならよい。項目を別の外側の行へ移すと、移した先で作り直される(フォーカスや入力中の値は残らない)。
    - `connect` では、外側から内側までのキーの列で行を引く:`use(items).element(["g1", "i3"])`、`use(items).keyOf(event)` は `["g1", "i3"]` を返す。行ごとの `defineInitial(items, …)` も `get(["g1", "i3"])`。内側の行の中の `ref` は、内側の一覧から引く(外側の一覧の `ref(key, …)` で引くと例外)。
    - `row.each` の一覧は、その行のすぐ中に描く。さらに内側の一覧の行の中には描けない(例外)。
    - `defineEach` の一覧は、別の一覧の行の中に描けない(例外)。行の中の一覧は必ず `row.each` で宣言する。行ごとに状態や `connect` が要るときだけ、行をスタンザにする。
  - 列挙値によって文字や属性だけを変えるときは、`defineDerived` か `defineEach` の項目を作る関数で値を引く。[ショートカットの例](examples/settings-dialog/panels.tsx)では、外側の一覧の行を `ShortcutRow` にし、行ごとに `defineEach(props, p => model.comboKeys(p.combo), key => key.name)` でキーを並べる。`ArrowLeft` なら `←` といった表示を表から引き、キーごとに 1 つの `<kbd>` に束縛する。
  - SVG の記号なら、文書内に `<symbol id="left">…</symbol>` などを用意し、`<svg><use href={key.bind.icon} /></svg>` に `"#left"` などを渡せる。候補ごとの `present` は要らない。
  - **再帰**。行のスタンザは、自分の一覧の行に自分自身を置ける(ファイルツリーの `TreeNode`)。
  - 行の中にも `ref={rename}` を書ける。行ごとにあるので、`use(rename)` ではなく `use(rows).ref(key, rename)` で引く(`use(rename)` は例外になる)。
  - 1 つの要素に置ける一覧は 1 つ。2 種類の一覧(ペインと境界線など)は、別々の要素に置いて重ねる。
- **要素ごとの数値(位置や大きさ)は CSS 変数に束縛し、CSS の `var()` で読む**:`style={{ [`--${x}`]: row.bind.x }}` と `left: calc(var(--${x}) * 100%)`。
  - `style` に書けるのは**カスタムプロパティ(`--` で始まるキー)だけ**。値は有限の数値か、その束縛(`bind`、派生、行の `bind`)。`null` / `undefined` ならその変数を外す。文字列(`style="…"`)、`--` で始まらないキー(`color`)、数値以外の値(文字列、`NaN`、真偽値)は描画時、または値が数値以外になったときの例外。見た目は `style` 欄の CSS に書く。ランタイムは値が変わったときだけ `style.setProperty` で書く(作者が `style` 属性を書くわけではない)。
  - **名前は `defineName` で作り、`style` 欄(CSS)で `@property --${x} { syntax: "<number>"; inherits: false; initial-value: 0; }` と登録する。**`@property` があることと `inherits: false` は描画時に検査し(ない、または `inherits: false` でないと描画エラー。`css.island` の中の `@property` は登録されない)、ブラウザが規則を受け付けたか(`syntax` と `initial-value` が合っているか。合わないとブラウザは黙って捨て、変数は受け継がれる)は、開発時にそのブラウザで検査して、見張りと同じ道(違反の数と `console.error`)で知らせる。登録しない変数は子孫に受け継がれ、要素が多く子も多いと、スタイルの計算が約 2.5 倍遅い(Chrome 156、子 20 個の要素 2000 個:登録なし 23.5〜24.8 ms、登録あり 9.4〜11.4 ms。登録した値は型付きの `attr()` の 9.2〜10.5 ms と同じ速さ)。
  - 例:`const x = defineName("x");` `view`:`<section style={{ [`--${x}`]: row.bind.x }} />`、`style`:`` css`@property --${x} { … } .pane { left: calc(var(--${x}) * 100%); }` ``(`examples/split-panes`)。
- **状態の初期値に、現在時刻や乱数を使わない。**初期値は定義の時点で 1 回だけ評価され、テンプレートにも、すべてのインスタンスにも同じ値が入る。時刻や乱数は `connect` や `defineHandler` で決めて操作の引数に渡す。
- **スタンザの `view` は根の要素を 1 つにする**(断片 `<>…</>` で複数の要素を並べない)。
- **派生した値**:状態から計算した値(条件、表示用の文字列)は `defineDerived` で宣言し、`view.bind.x` で束縛する。テキスト、属性、`.with(…)` の引数、条件に使える。`connect` で `textContent` を書かない。
- **子のスタンザは `<Child />` と置くだけで動く。**同じスタンザを何か所に置いてもよい。子に渡す値と操作は `props` に書く。子要素は、子が `<Slot />` を持つときに渡せる(8 章)。

---

### 5.1 描き直しは同期

アクションは状態をその場で変える。**単独のアクションや外側の `batch()` から戻った時点で、DOM は最新の状態に揃う。**`subscribe` はチャネルと影響を受けたスタンザの描画が揃ってから、その周回の最終値を受け取る。

```ts
const id = String(current.get().nextId);
live.add(Date.now());
lines.ref(id, main)?.focus();   // 新しい行はもうある
```

- フォーカスの移動は `connect` や `defineHandler` で要素の `focus()` を呼ぶ。描画される要素が状態で決まる場合は、`subscribe` の中で描画後の要素を参照できる。
- 描き直しの最中に状態が変わったら、終わってからもう一度描く。描き直しと `subscribe` の中で状態を変え続けると例外になる。
- **どこから呼んでも同じ。**`view` に書いたイベントから動くコード(命令の受け手 `use(cmd).handle(fn)`、props で受け取った関数)も、`connect` のリスナーも、アクションを呼んだ次の行から DOM は最新。受け手の中でアクションを呼んでから `focus()` してよい。
- 自動ではまとめない。1 つのイベントで操作が 2 つ以上動く(受け手がアクションを 2 つ呼ぶ、命令の受け手が複数ある、`.on({ bubble: true })`)と、その間の状態も 1 回ずつ描く。途中の状態を描きたくない(派生が途中の状態を想定していない)ときは、`batch(fn)` で包む。
- `batch(fn)` で複数の操作をまとめられる。**`batch` の内側では DOM は古い**(描くのは外側のバッチから戻るとき)。`get()` はバッチの途中でも最新の状態を返す。入れ子のバッチは外側で描画する。
- `batch` がまとめるのはコールバックの同期部分。`await` の後は次の同期処理として扱う。コールバックが例外を投げた場合も、すでに変えた状態を描画してから例外を返す。

```ts
import { batch } from "poetic";

batch(() => {
  editorStore.actions.open(id);
  editorStore.actions.selectLine(12);
});
// DOM は両方の操作を反映済み。
```
- **例外:ブラウザが描き直しの前の DOM を必要とするとき**は、1 フレーム遅らせてよい。`dragstart` でドラッグ中の印(半透明など)を付けると、ブラウザがドラッグ像を撮る前に描き直されて、像まで半透明になる。この場合は `requestAnimationFrame(() => live.dragStart(id))` と、操作の呼び出しを遅らせる(遅らせるのは操作で、DOM を直接書かない)。

## 6. CSS(`style`)

スタンザの `style` は、ランタイムが `@scope` で包み、カスケードレイヤー `poetic` に入れる。**自分の領域にだけ効き、子のスタンザの中身には効かない。**

```css
@layer poetic {
  @scope ([data-stanza="<このスタンザの ID>"]) to (:scope [data-stanza] > *, :scope [data-slot] > *) { /* 書いた CSS */ }
}
```

- **スタンザの CSS は既定の見た目で、導入先の CSS が上書きできる。**レイヤーの外にある導入先の CSS(Tailwind v3、既存アプリの CSS)は、詳細度に関係なくスタンザに勝つ。`@scope` はスタンザの CSS を外へ漏らさないだけで、外の CSS が中に効くのは止めない。
  - 導入先のリセット(`button { padding: 0 }` など)も勝つ。スタンザの見た目を残したいリセットは、`poetic` より前のレイヤーに入れる(`@layer base, poetic;` と宣言してから `@layer base { … }`。`examples/shared.css`)。
  - ランタイムはレイヤーの順序を宣言しない。スタンザのシートは文書のシートより後ろに並ぶので、導入先が宣言したレイヤーには、何もしなければスタンザが勝つ。Tailwind v4 は、宣言に `poetic` を書いて、preflight には勝ち、ユーティリティには負ける位置に置く:`@layer theme, base, poetic, components, utilities;` を `@import "tailwindcss";` の前に書く。
  - スタンザの CSS に `!important` を書かない。レイヤーの中の `!important` は順序が反転し、導入先から上書きできなくなる。
- **`style` には `` css`…` `` を 1 つか、`` css`…` `` と `` css.island`…` `` を並べた配列を渡す。**配列は種類ごとに書いた順につなぐ。複数のスタンザで使う断片(`` const focusRing = css`…` ``)を作って並べてもよい。`` css.island`…` `` は島の中身に向けた CSS で、レイヤーの外に置く(8 章「島の中の見た目」)。

- **根の要素は `:scope` で指す。**スコープの中のセレクタは根の子孫にしか一致しないので、根の要素のクラス(`.sidebar { … }`)では指せない(描画エラー)。`:scope { … }` か `&.sidebar { … }` と書く。
- **自分の中の要素は、そのままクラスやタグで指す**(`.resizer`、`ul`)。クラス名は他のスタンザと衝突しない。
- **子のスタンザの根の要素は、親が配置できる**(`grid-column`、`margin` など)。子の中身には届かない。親と子が子の根の要素に同じ詳細度で指定したら、子が勝つ。中身の見た目は子が決め、置き場所は親が決める。
- **`html`、`body`、`:root` はスタンザの CSS で指せない**(描画エラー)。文書全体の見た目は静的な CSS に書く。
- **スタンザの CSS でチャネルの状態を読むには `channel.is(key, value)` を使う。**単独で書けば自分の根の要素、後ろに子孫セレクタを続ければ自分の中の要素を指す。

```css
${layoutChannel.is("dense", true)} { gap: 4px; }               /* 根の要素 */
${layoutChannel.is("dense", true)} .item { padding: 2px; }     /* 自分の中の要素 */
```

**children の中身**(8 章)は、DOM の上では枠の中にあるが、見た目は書いた側が決める。

```css
/* children を渡したスタンザは、枠の中にある自分の差し込み口にもスコープする */
@scope ([data-stanza="<ID>"], [data-slot-owner="<ID>"]) to (:scope [data-stanza] > *, :scope [data-slot] > *) { … }
```

- **書いた側の CSS は、枠の中の中身に効く**(`.line b { … }`)。
- **枠の CSS は、差し込み口の要素までで止まる。**中身には届かない(枠の `button { width: 100% }` は中身のボタンに効かない)。子の根の要素を親が配置するのと同じで、差し込み口の要素は「中身を持たない子」として枠が並べ方を決める。
- **差し込み口の要素は枠のもの。**書いた側の、根を主語にした規則(`:scope { … }`、`&.x { … }`、`${ch.is(…)} { … }`)は差し込み口に当たらない(ランタイムが `:not([data-slot])` を付ける)。差し込み口の中では、先祖の位置の `:scope` は差し込み口の要素を指す(`:scope > p` は中身の最上位の `p`)。
- 継承する値(`color`、`font`、CSS 変数)は木に沿って枠から中身へ継承される。枠から中身へ見た目の調整値を渡すなら CSS 変数を使う。
- **`@media`、`@supports`、`@container`、`@layer` は書ける**(中のセレクタにも `@scope` が掛かる)。**`@keyframes`、`@property`、`@font-face` は大域**で、`@scope` の中に書いても外に効き、同じ名前を書いた別のスタンザと黙って上書きし合う。スタンザでは名前に `defineName` の戻り値を使う(直書きは描画エラー)。文書で共有する大域の名前は静的な CSS に書く。

```tsx
const Spinner = (): StanzaDefinition => {
  const spin = defineName("spin");     // "spin-3" のように、ほかのスタンザと重ならない名前
  const angle = defineName("angle");
  return {
    view: …,
    style: css`
      @keyframes ${spin} { to { rotate: 1turn } }
      @property --${angle} { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
      .icon { animation: ${spin} 1s linear infinite; }
    `,
  };
};
```

  名前は CSS のためのもの。状態の保存のキーなどには使わない。

---

## 7. チャネル

チャネルは、ストアや外部の状態を `<html>` の `data-*` 属性と CSS 変数に写す契約。書き込み元は `createRoot({ channels })` で指定する。スタンザはチャネル定義を import し、CSS から読む。

```ts
// layout.channel.ts
import { createChannel, oneOf, px } from "poetic";

export const layout = createChannel("layout", {
  mode: oneOf(["list", "grid"], { default: "list" }),
  gap: px({ min: 0, max: 32, default: 8 }),
});
```

```ts
// main.ts
import { createRoot, createStore } from "poetic";
import { layout } from "./layout.channel.ts";
import { App } from "./app.tsx";

const initial: { mode: "list" | "grid"; gap: number } = { mode: "list", gap: 8 };
const settings = createStore({ initial, actions: {} });
const root = createRoot({ channels: [layout.from(settings, st => ({ mode: st.mode, gap: st.gap }))] });
root.mount(App, document.body);
```

読み手のスタンザは、配置の深さにかかわらず同じ `layout` を import し、CSS で使う。

```tsx
style: css`
  :scope { gap: ${layout.var("gap")}; }
  ${layout.is("mode", "grid")} { display: grid; }
`,
```

- `from` はストアか `LiveValue` を受け取る。`LiveValue` は現在値を返す `get` と、変更を知らせる `subscribe` を持つ。写す関数はチャネルのキーをすべて返す。同じ名前のチャネルを `channels` に 2 回書くと例外になる。
- ルートは起動時に現在値を写し、元の値が変わったら、そのチャネルだけを書き直す。ルートの `stop()` で購読を外し、チャネルが書いた属性と CSS 変数を取り除く。
- `channels` は `createRoot` の設定に書く。スタンザの戻り値に書くと型検査と実行時の両方で拒否される。
- `bool` と `oneOf` は属性に写り、`is()` で読む。ほかは CSS 変数に写り、`var()` で読む。属性名は `data-<チャネル名>-<キー>`、CSS 変数名は `--<チャネル名>-<キー>`。
- CSS 変数の種類。どれも値を検査してから書き、形の崩れた値は例外になる(`;` や `}` で宣言を抜けることはできない)。数値の種類は範囲外を丸めて収める。

| 種類 | 状態の値 | CSS の値 | 使いどころ |
|---|---|---|---|
| `px({ min, max, default })` | 数値 | `12px`(整数に丸める) | 幅、間隔 |
| `dimension(単位, { min, max, default })` | 数値 | `1.25rem`、`90deg`、`150ms`、`2fr` | 長さ、角度、時間、比。単位は CSS の単位(`CssUnit`) |
| `percent({ min, max, default })` | 数値 | `50%` | 比率 |
| `num({ min, max, default, integer? })` | 数値 | `0.3` | `flex-grow`、`opacity`、`line-height`、`font-weight` |
| `color({ default })` | 文字列 | `#245cc5`、`oklch(70% 0.1 250)` | テーマの色。16 進、色の名前、`rgb()` / `hsl()` / `hwb()` / `lab()` / `lch()` / `oklab()` / `oklch()` / `color()`(中は数値と `none` だけ) |
| `fontFamily({ default })` | 文字列の配列 | `"Hiragino Sans", sans-serif` | 書体。総称名は引用符なし、ほかは文字列にする |
| `keyword(候補, { default })` | 候補のどれか | `dashed` | `border-style` など、語で決まる値を `var()` で読むとき(`oneOf` は属性に写り `is()` で読む) |
| `text({ default, maxLength? })` | 文字列 | `"…"`(引用符で囲み、逃がす) | `content` |
| `image({ default })` | URL か `null` | `url("…")` / `none` | 壁紙。URL は `<img src>` と同じ規則(相対、`http(s)`、画像の `data:`) |

  テーマのように変数の名前が決まっているものは、チャネルに静的に宣言し、値を状態から渡す(`theme.from(store, st => st.theme)`)。`<style>` を注入しない。
- CSS は `is(key, value)` で条件を読み、`var(key)` で長さを読む。キーと値の型、名前、既定値は共有定義から決まる。
- 子の処理に必要なローカルの値や操作は props で渡す。

### 一時的な表示

ドラッグ中の幅などは、一時的な状態として確定値と分けて持つ。CSS に渡す値は `from` の写す関数で選び、保存や購読には確定値を使う。サイドバーはドラッグ中の幅があればそれを CSS に渡し、ドラッグ終了時に幅の確定と一時状態の消去を同じ操作で行う。

行や要素の範囲で完結する値は、`data-*` など自分の DOM に束縛する。文書全体の CSS で使う値は、ルートで指定したデータソースからチャネルを通して `<html>` に写す。

---

## 8. connect と子のスタンザ

`connect` の相手は、自分の DOM とブラウザの API。道具は `use`、`signal`、`unsafeElement`。書くのは、連続するジェスチャー、ポインターの捕捉、`focus()` などのブラウザの API、Observer、タイマー、`fetch`、グローバルなキー、保存。子のスタンザの DOM には触らない。子への依存は、置き場所の属性で渡す(下の「依存」)。

- `connect` のリスナーや購読には、必ず `{ signal }` を付ける(取っ手の `addEventListener` は、`signal` がないと例外)。

### 要素の取っ手

`use(ref)` と `use(rows)` が返すのは、見た目を作らない操作だけを持つ取っ手。型は `defineRef` のタグ名で決まる。

| 取っ手 | 操作 |
|---|---|
| すべての要素 | `addEventListener`(`signal` 必須)、`focus`、`blur`、`scrollIntoView`、`getBoundingClientRect`、`setPointerCapture` / `releasePointerCapture` / `hasPointerCapture`、`contains` |
| `input`、`textarea` | 上に加えて `value`、`selectionStart` / `selectionEnd`(読むだけ)、`select()`、`setSelectionRange()`(`input` は `checked` も) |
| `select` | 上に加えて `value` |
| `dialog` | 上に加えて `showModal()`、`close()`、`open`(読むだけ) |

- `textContent`、`setAttribute`、`classList`、`querySelector`、`parentElement` はない。表示は束縛で書き、別の要素は `ref` を付けて引く。
- **一覧の行**は `use(rows)` で引く:`element(key)` は行の根、`ref(key, rename)` は行の中の ref。イベントがどの行で起きたかは `keyOf(event)`、どの行のどの ref かは `keyOf(event, rename)`(その ref の中で起きたときだけキーを返す)。
- **フォームの値はブラウザが持つ。**入力中の値を状態に写す必要はなく、始めるときに `defineInitial` で入れて確定時に読むことも、状態から差分プロパティ同期で束縛することもできる。
  - **束縛(差分プロパティ同期)**:`<input value={state.bind.text} />`、`<input type="checkbox" checked={state.bind.enabled} />`、`<select value={state.bind.fit}>…</select>`、`<textarea>{state.bind.body}</textarea>`(または `<textarea value={state.bind.body} />`)と束縛できる。ランタイムは DOM の現在値(`value` / `checked`)と異なる場合だけプロパティを書き換える。`<select>` の `value` は `<option>` の更新後に揃える。`<option>` の `selected` は引き続き束縛できない(定数か `defineInitial`)。
  - **初期値は `defineInitial` で入れる。**`const title = defineInitial(props, p => p.title)` と宣言し、`<input value={title} />` と書く。要素を置いたとき(起動、一覧の行を足したとき、`present` で置いたとき)に 1 回だけ計算して、属性(フォームの reset で戻る値)といまの値の両方に入れる。元が後で変わっても書き直さない。束縛の表には載らない。
  - チェックボックスのように、クリックで状態も変える欄は、初期値を `defineInitial` で入れ、`onchange` で操作を呼ぶ(欄と状態が一緒に変わる)。状態が別の所から変わって欄を合わせたいときは、`connect` で取っ手に書く(`use(field).checked = …`)。
  - 入れ直す(取り消し、別の文書を開いた)ときは、`connect` で `use(title).get()` を読んで取っ手に書く。
  - **入力中の値から計算した表示**(文字数、頻出語)は、`input` のリスナーで `value` を読んで計算し、**結果だけ**を操作で状態に入れてよい。値そのものは状態に入れない。
  - 数の決まった入力欄(エディタ A と B)は、`defineRef("textarea")` を欄の数だけ書く。初めの値が定数なら、マークアップにそのまま書いてよい(`<textarea>{model.texts.a}</textarea>`)。
  - 一覧の行の入力欄の初めの値は、`defineInitial(rows, item => item.text)` を行の中に書く(`<input value={text} />`)。行を足したときに入れ、並べ替えや項目の変化では書き直さない(利用者が書いた値が残る)。
  - **取っ手で `value` を書けるのは、利用者が編集する値を持つ欄だけ**(テキストの類の `input`、`range`、`color`、日付の類、`textarea`、`select`)。`input` の `type` が `checkbox` / `radio` / `hidden` / `button` / `submit` / `reset` / `image` のとき、取っ手に `value` を書くと例外になる(読むことはできる)。これらの `value` は属性に映るか、書けない。JSX の属性に書き、変わる値は状態から束縛する(`<input type="checkbox" value={state.bind.id} />`)。チェックの状態は `checked` で動かす。
  - `<input type="file">` は `connect` で `const input = use(fileRef)` とし、変更時に `input.files?.[0]` で選択を読む。`files` は読み取り専用。選択を外すには `input.value = ""` とする。空でない値を書くと例外になる。
- `event.target` は生の要素なので、書けてしまう。書かない。行や ref を知りたいときは `keyOf` を使う。
- 生の要素がどうしても要るとき(`MutationObserver` で観察する)は `unsafeElement(handle)` で取り出す。読むだけに使う。書けば開発中に知らせが出る。島(`IslandElement`)を渡すと、外のライブラリに渡すための `HTMLElement` になる(下の「島」)。
- **開発時の見張り**:描き直し以外で DOM が変わると、スタンザの ID を付けて `console.error` に出し、`window.__stanza.violations` にスタンザごとの数を数える。`<dialog>` / `<details>` の `open` はブラウザが書くので数えない。本番の束には入らない。
### 島:`Island`

外のライブラリ(コードエディタ、地図、リッチテキスト)や `contenteditable` のように、**ランタイム以外が DOM の構造を作る部分**は、島に置く。

```tsx
import { Island } from "poetic";

const body = defineRef(Island);

return {
  view: html(
    <div class="editor">
      <Island ref={body} class="body" contenteditable="true" role="textbox" aria-label="本文" />
    </div>
  ),
  connect: ({ use, signal }) => {
    const el = use(body);                                   // 生の要素(IslandElement)
    el.setHTML(use(props).body);                              // 文字列の HTML は、スクリプトになりうるものを消して入る
    el.addEventListener("input", () => use(actions).edited(count(el)), { signal });
    use(save).addEventListener("click", () => use(props).commit(el.innerHTML), { signal });
  },
};
```

- `<Island />` は `<div data-island>` になる。中身は描かれず、空で始まる。
- **島の中はランタイムの外。**ランタイムは中を描かず、開発時の見張りも数えない。`use(body)` は取っ手ではなく生の要素を返し、中の要素は何をしてもよい(外のライブラリを `new Editor(el)` で作るなど)。島の外の要素は、これまでどおり書いてはいけない。
- **外のライブラリに渡すときは `unsafeElement(use(body))`。**`use(body)` の型(`IslandElement`)は HTML の書き込みの口を外してあるので、`Element` / `HTMLElement` を受け取る API(`new EditorView({ parent })`、地図、`mount` の置き先)にはそのまま渡せない。`unsafeElement` で `HTMLElement` にして渡す。型の守りはそこで終わり、中で何を書くかはライブラリが受け持つ。ライブラリは `connect` で作り、`signal` の中断で破棄する(`signal.addEventListener("abort", () => view.destroy(), { once: true })`)。例は `examples/code-editor`(CodeMirror 6)。
- **ライブラリ → 状態は結果だけ、状態 → ライブラリは `subscribe` で。**本文そのものはライブラリが持ち、状態には読んだ結果(文字数、カーソルの位置、見出し)と確定した値(保存した本文)を入れる。状態からライブラリへ戻すもの(本文の入れ直し、読み取り専用、命令)は、それだけを `defineDerived` で取り出して `subscribe` し、前の値と違うときだけライブラリに渡す。結果を入れるアクションがこの派生を変えない形にしておけば、往復しない。外から本文を入れ直すときは、本文を比べる代わりに番号(`revision`)を増やす。
- **外からライブラリに命令を送る(書式バー → アクティブなエディタ)には、命令(`createCommand`)を使う。**命令は状態の写しではなく一度きりの出来事なので、状態に置かない。

```ts
// editor.commands.ts — 契約。型と名前だけ(ストアやチャネルと同じ)
export const bold = createCommand("bold");
export const jump = createCommand<number>("jump");   // 引数の型
```

```tsx
// 送る側(書式バー、アウトライン)
const b = defineCommand(bold);
const j = defineCommand(jump);
view: html(<nav>
  <button onclick={b.send}>B</button>
  <button onclick={j.send.with(row.bind.line)}>{row.bind.text}</button>
</nav>)

// 受ける側(エディタ)。宛先は受ける側が決める
connect: ({ use, signal }) => {
  use(b).handle(() => { if (use(props).current) toggleBold(view); }, { signal });
}
```

  - 送ると、いま受けているスタンザの関数を、受けた順にその場で呼ぶ。受け手がなければ何もしない。送る側は、どのスタンザが受けるかを知らない。
  - 命令は、同じ契約を受けている文書内のスタンザすべてに届く(`mount` で別に置いたスタンザにも)。
  - `handle` には `connect` の `signal` を渡す(必須)。スタンザが止まると受けなくなる。
  - 受け手の関数が投げても残りの受け手は呼ばれ、例外は受けたスタンザのものとして `onError` に送る(`phase` は `command`)。送った側には投げない。
  - 状態の写し(本文の入れ直し、読み取り専用)は今まで通り状態に置き、`subscribe` で渡す。命令にするのは、選択やカーソルに対する一度きりの操作だけ。
- 島に書けるのは `ref`(必須)と、束縛でない属性(`class`、`contenteditable`、`aria-*` など)だけ。束縛、イベント、子要素は書けない(型エラーか描画エラー)。島そのものの属性も外のライブラリが書きうるからである。イベントは `connect` で `el.addEventListener` する。
- **境界の約束**:中から外へは、イベントを受けて**結果だけ**をアクションで状態に入れる(文字数、書式、確定した中身)。入力中の中身は島が持つ(フォームの値と同じ)。外から中へは、`connect` で `get` と `subscribe` を読んでライブラリに渡す。
- 島はスタンザや一覧の行の根にはできない(要素で包む)。**条件で出し入れする要素(`<div present={x}>…</div>`)の中にも置けない**(置き直したときに `connect` が動き直さず、空のままになる)。出し入れするときは、島を持つスタンザを条件で置く(`<Editor present={open} />`)。外すと `signal` が切れるので、そこでライブラリを破棄する。
- 一覧の行の中の島は `use(rows).ref(key, body)` で引く(生の要素)。
- スタンザの `style` は島の中にも効く(`.body p { … }`)。外のライブラリが持つ大域の CSS は、静的な CSS に置く。
- **島の中の見た目は `` css.island`…` `` に書く。**ライブラリが実行時に挿す `<style>`(CodeMirror の基本のテーマと `EditorView.theme`)はレイヤーの外にあるので、レイヤー `poetic` に入る `` css`…` `` では、詳細度に関係なくライブラリが勝つ。`` css.island`…` `` は同じ `@scope` の中で島の要素の下に入れ子にし、レイヤーの外に置く。

```tsx
style: [
  css`.body { height: 260px; }`,                        // 島そのものの箱
  css.island`
    .cm-scroller { line-height: 1.6; }                  // [data-island] .cm-scroller になる
    &.body .cm-cursor { border-left-color: var(--accent); }   // 島を絞るときは & で島の要素を指す
  `,
],
```

  - ライブラリの規則と詳細度で勝負になる。島の要素の分だけ属性 1 つ重く、同じ詳細度なら `@scope` の近さで勝つ。ライブラリが重いセレクタで決めている性質(CodeMirror の選択範囲の色など)は、張り合わずにライブラリのテーマの仕組みに書く。`!important` は書かない。
  - 範囲は `` css`…` `` と同じで、子のスタンザや島の中に `mount` したスタンザの中身には効かない。`:scope` は書けない(描画エラー)。
  - レイヤーの外なので、導入先の CSS とも詳細度で比べられる。導入先から上書きできるようにしておきたい見た目は `` css`…` `` に書く。
  - 色は CSS 変数(`var(--text)`、チャネルの変数)で渡せば、ページのテーマに追従する。
- **島への HTML の書き込みは `setHTML(html)` と `setTrustedHTML(html)` の 2 つだけ。**`use(body)` の型(`IslandElement`)では、`innerHTML` と `outerHTML` は読み取り専用で、`insertAdjacentHTML` と `setHTMLUnsafe` は持たない。読む(保存のときに `el.innerHTML` を読む)のはそのまま書ける。`outerHTML` の書き込みは島自体を置き換えて `connect` の前提を壊すので、代わりの API は設けない。
  - **`setHTML(html: string)`**:文字列を受けて、Sanitizer API の既定と同じく、スクリプトになりうるもの(`script`、フレーム、プラグイン、`on*` などのイベント属性、`javascript:` の URL、`srcdoc`)を消してから入れる。ブラウザに `Element.setHTML` があればそれに任せ(`Sanitizer` があれば「消す要素の一覧だけ」の設定を渡す。許可の一覧は渡さないので、`class` や `img` など安全なものは残る)、なければランタイムの最小の消し方に落とす(`DOMParser` で解析して消し、作った木を移す。`innerHTML` は経ない)。どちらも、ブラウザが必ず消すもの(`script`、`on*` 属性、`javascript:` の URL)に、`iframe`、プラグイン、`base` / `link` / `meta`、`style` などを足して消す。保存した HTML などの文字列は、ふつうこちらで入れる。SVG の細部(`use`、`animate` など)はブラウザの既定の処理に任せるので、ブラウザとフォールバックで残る要素が少し違いうる。ブラウザの版によっても差があるので、残る書式を厳密に揃えたいときは、呼び出し側で足す(今は未対応)。
  - **保存する値は消していない。**`commit(el.innerHTML)` で保存した HTML には、島に入れたもの以外は消されずに残る。保存した値は、表示するときに必ず `setHTML` を通す。
  - **`setTrustedHTML(html: TrustedHTML, options?)`**:ポリシー(`trustedTypes.createPolicy`)を通した値を受ける。**既定は `setHTML` と同じ消し方**で、`{ sanitize: false }` を渡したときだけ消さずに入れる(呼び出し側のポリシーが安全を保証するとき)。文字列は `TrustedHTML` に代入できないので、型エラーになる。
  - Trusted Types を強制する配信(CSP の `require-trusted-types-for 'script'`)でも、`setHTML` のフォールバックは内部ポリシー `poetic-island-parse` で `DOMParser` に渡す。配信側の `trusted-types` の許可リストを絞るときは、この名前を加える(加えないと、ブラウザの `setHTML` がない環境でだけ例外になる)。
- 型で止められるのは `IslandElement` を通した書き込みだけ。`document.querySelector` などで取った生の DOM には効かない。実行時にも止めるには、配信側で CSP の `require-trusted-types-for 'script'` を付ける(文字列を受け入れるデフォルトポリシーは置かない)。
- HTML の文字列を表示するだけでも島を使う(束縛はテキストしか書けない)。

- **単発のクリックやキーは `connect` ではなく、アクションと `onclick` で書く。**依存(`props`)で受け取った関数も `onclick={props.x}` と書ける。DOM の値を読む操作は、その要素を持つスタンザの `connect` のリスナーで書く。
- 起動時は、すでに置かれた子を起動し、自分の最初の描画を終えてから `connect` を呼ぶ。一覧や条件で追加された子は、配置されたときに起動する。

### 依存:`props` と置き場所の属性

```tsx
import { html, type Props, type StanzaDefinition } from "poetic";

export const Header = (props: Props<{ title: string; close: () => void }>): StanzaDefinition => {
  return {
    view: html(<header><h2>{props.bind.title}</h2><button onclick={props.close}>閉じる</button></header>),
  };
};
```

親は、子を置くところで属性として渡す。属性の型は、子の `Props<…>` の型引数から決まる。

```tsx
<Header title={state.bind.title} close={actions.close} />
<AppearancePanel settings={state} setMode={actions.setMode} />
{rows.map(row => <ShortcutRow id={row.bind.id} label={row.bind.label} combo={row.bind.combo} setCombo={actions.setCombo} />)}
```

| 子の型 | 渡すもの | 子が受け取るもの |
|---|---|---|
| 関数 | 自分のアクション(`actions.x`、`actions.x.with(row.bind.id)`)、または自分が受け取った関数(`props.x`。子にそのまま渡す) | その関数を呼ぶ関数 |
| `StateView<S>` | 自分の状態(`state`) | 読むだけの状態(`get`、`subscribe`) |
| 文字列、数、真偽値、`null` | その値、または自分の束縛(`title={row.bind.title}`、`fontSize={state.bind.fontSize}`、`props.bind.x`) | その値。束縛なら、値が変わったときに子も描き直す |
| オブジェクト | 自分の束縛(`item={row.value}`、`doc={row.bind.doc}`、`doc={cur.bind.doc}`、`doc={props.bind.doc}`) | そのオブジェクト。子は `props.bind.doc.bind.title` と欄を束縛する |

- 渡せるのはこの 4 種類。依存は描くときに `data-stanza-needs` に書き出され、ランタイムがそこから組み立てる(クロージャは渡せない)。
- 他のスタンザが持つハンドルは渡せない(描画エラー)。
- 定義関数が引数で `props` を受け取る場合は、置き場所に属性が要る。受け取り口のないスタンザに依存の属性を渡すと描画エラーになる。
- **受け取った値をマークアップで束縛する(props)**:`<span>{props.bind.title}</span>`、`<img src={props.bind.src} />`、オブジェクトなら欄まで下りて `{props.bind.doc.bind.title}`(途中が `null` なら空)。`connect` では `use(props).title` で今の値を読める(読むたびに親の値を引く)。
- 受け取った値から計算するときは `defineDerived(props, d => ({ … }))`。変わったことを `connect` で知るには、その派生の値を `use(view).subscribe(…)` する。
- 条件(`<X present={x} />`)を付けても、型から `null` は外れない。親の束縛が `Doc | null` なら、子も `doc: Doc | null` と受け取る。

### 描き直しの差分

親が描き直したとき、子(一覧の行のスタンザと、束縛を受け取った子)は**入力が変わったときだけ**描き直す。束縛で受け取った各値を `Object.is` で比べる。

- **モデルは、変えていないオブジェクトをそのまま返す。**変えた項目だけ `{ ...doc, title }` と作り直す。すべてを作り直すと(`docs.map(d => ({ ...d }))`)、すべての子が描き直される(型でもビルドでも止まらない)。
- **状態はその場で書き換えない。**遷移は、変えた所を作り直した新しいオブジェクトを返す。`st.items.push(x)` や `st.n++` で書き換えて同じ参照を返すと、変わっていないとみなして描き直さない。ランタイムは、この誤りを検出しない(凍らせることもしない)。外から渡す値(`LiveValue`)の `get` も同じで、変わったら新しいオブジェクトを返す。
- `row.bind.x` を渡した場合、項目を作り直しても欄の値が同じなら描き直さない。`row.value` を渡した場合は項目全体の参照を比べる。
- 開発時は `window.__stanza.renders` にスタンザごとの描き直しの回数が出る。

### 子要素:children と `Slot`

置かれた側に `<Slot />` があれば、置く側は子要素(children)を渡せる。中身を知らない枠(開閉する枠、カード、ダイアログの枠)を、中身を変えて使い回すためのもの。

```tsx
import { html, Slot, css, defineState, type Props, type StanzaDefinition } from "poetic";

// 枠:中身を知らない
export const Collapsible = (props: Props<{ title: string }>): StanzaDefinition => {
  const [state, actions] = defineState({ open: true }, { toggle: st => ({ open: !st.open }) });
  return {
    view: html(
      <section data-open={state.bind.open}>
        <button type="button" onclick={actions.toggle}>{props.bind.title}</button>
        <Slot class="body" />
      </section>
    ),
    style: css`:scope[data-open="false"] .body { display: none; }`,
  };
};

// 置く側:中身を書く
view: html(
  <div>
    <Collapsible title="カウンター">
      <p>回数:<b>{state.bind.count}</b></p>
      <button type="button" onclick={actions.inc}>+1</button>
      <Counter value={state.bind.count} reset={actions.reset} />
    </Collapsible>
  </div>
),
```

- **中身の持ち主は書いた側(置いた側)。**DOM の上では枠の中に入るが、中の束縛・イベント・一覧・ref・置いたスタンザは、すべて書いた側のもの。上の `state`、`actions`、`<Counter>` の依存は、置いた側のものである。React で children が書いた側の値を閉じ込めるのと同じ。
- 枠は中身に何も渡さないし、中身から何も受け取らない。枠が中身に値を渡したくなったら、それは children ではなく依存(`props`)で受け取る子にする。
- `<Slot />` は `<div data-slot data-slot-owner="置いた側の ID">` になる。書けるのは `class` だけ。中身の並べ方(`display: grid`、`gap`)は、枠がこの要素に書く。
- `<Slot />` は 1 つのスタンザに 1 つだけ。**条件で出し入れする要素と一覧の行の中には置けない**(出し入れは、置いた側が中身に条件を書くか、枠を条件で置く)。置いたスタンザの children の中にも書けない(差し込み口を先へ渡せない)。どれも描画エラー。
- `<Slot />` のないスタンザに子要素を渡すと描画エラー。`<Slot />` があって子要素を渡さなければ、空の差し込み口になる。
- children を渡したスタンザも条件つきで置ける(`<Card present={x}>…</Card>`)。外すと、中身に置いたスタンザも止まる。
- 一覧の行のスタンザ(`rows.map(() => <X>…</X>)`)には子要素を渡せない。
- 枠の中に枠を入れ子にしてよい。中身はどの深さでも書いた側のもの。

### 一覧の行にある要素を操作する

`rows.map` の中で付けた要素 ref は、一覧のキーと組にして引く。たとえば分割エディタでは、ペインとツールバーを同じスタンザに置き、クリック時に選択中の行の入力欄を引く。

```tsx
const field = defineRef("textarea");
// panes.map(row => <section><textarea ref={field} /></section>) で配置する

connect: ({ use, signal }) => {
  const current = use(state);
  const rows = use(panes);
  use(button).addEventListener("click", () => {
    rows.ref(current.get().focused, field)?.focus();
  }, { signal });
},
```

### 兄弟で状態を共有する

- **分けなくてよいなら、1 つのスタンザにする。**同じ状態から描く部分(エディタ、パネル、ステータスバー)は、使い回さないなら 1 つのスタンザに置くのがいちばん短い。
- 分けるときは、状態を共通の親に置き、`settings={state}` と `setMode={actions.setMode}` で子に渡す。
- 子が表示に使う値は、状態ごとではなく値の束縛で渡す(`fontSize={state.bind.fontSize}`、子は `props.bind.fontSize`)。状態ごと渡す(`settings={state}`)のは、子が `connect` で `get()` や `subscribe` を使うときだけ。
- **明示的セレクタ購読(`watch`)**:状態やストアの一部だけを見張りたいときは `watch(use(panel), st => st.tab, (next, prev) => …, { signal, immediate: true })` を使う(既定は `Object.is` で比較し、`equals` で比較関数を指定できる)。暗黙の自動依存追跡は行わない。
- **静的な依存注入(`createContext` / `defineContext`)**:複数のスタンザや深い子孫で共有する操作・サービスは、`createContext<T>("name")` で契約を作り、`createRoot({ context: [ctx.provide(value)] })` または `mount(App, el, { context: [ctx.provide(value)] })` で提供する。各スタンザは `const svc = defineContext(ctx)` で宣言し、`connect` / `defineHandler` では `use(svc)` で実体を、JSX のイベントでは `onclick={svc.open.with(…)}` のように関数の欄を直接使える。マウント時に 1 回だけ解決され、再描画は起こさない。既定値が要るなら `createContext("name", { default: value })`。
- **文書全体の値は、共有ストアで配る**(9 章の「ストア」)。使うスタンザが `defineStore` で読み、間のスタンザは何も中継しない。同じストアを参照すると同じ状態を読む。
- 局所的な受け渡し(一覧 → 行、パネル → 中身)は、置き場所の依存で渡す。間にあるスタンザは、受け取った依存をそのまま先へ渡せる(`<DocRow select={props.select} />`)。一覧も受け取った値から作れる(`defineEach(props, d => d.rows, r => r.id)`)。
- 中継が長くなるなら、間のスタンザを枠(children)にできないかを考える。children の中身は書いた側のものなので、枠は何も中継しなくてよい。

---

### 子の寿命と条件付きの配置

| 書き方 | DOM | 振る舞い(`connect`) | 状態 |
|---|---|---|---|
| `<X />` | いつもある | 親と同じ寿命 | 保つ |
| `<X present={view.bind.flag} />` | 条件が true の間だけ | 条件が true の間だけ | 外すと捨てる。置き直すと初期状態から |
| `rows.map(() => <X />)` | 行の数だけ | 行ごとのインスタンス | 行ごと |

- 条件が false になると DOM を外し、子孫の `connect` に渡した `signal` も中断する。あとで表示を戻したときに要る値は、置く側の状態に持ち、属性で渡す。
- DOM を保ったまま表示を切り替えるときは `hidden` や CSS を使う。
- **一覧の行に置くスタンザ**も、置き場所の属性で `props` を受け取る。表示などに必要な欄は `rows.map(row => <Row title={row.bind.title} />)`、項目全体が要る場合は `rows.map(row => <TreeNode item={row.value} />)` と書く。属性の型は TypeScript で確認できる。
  - 行ごとの一時的な状態(記録中かどうかなど)は、そのスタンザの `defineState` に持ち、自分の根の要素の `data-*` に束縛する。他から見たければ CSS の `:has()` で読む。チャネルは使わない(チャネルは `:root` に 1 つしか書けない)。
  - 操作に行のキーが要るなら、`id={row.bind.id}` と渡し、子で `props.pick.with(props.bind.id)` と書く。置く側で `pick={actions.pick.with(row.bind.id)}` と引数を束縛してもよい。

## 9. 起動とストア

`createRoot(options?)` は文書に一つのルートを作る。全体導入も部分導入も、返された `mount` で既存の要素にスタンザを置く。

```ts
const root = createRoot();
root.mount(App, document.body);
root.mount(Outline, document.querySelector("#outline")!);
```

`mount` は置き先の末尾に `view` の根を直接追加する。間に要素は作らない。たとえば `view` の根が `<div class="toolbar">` なら、置き先はツールバーの親にする。既存の `.toolbar` に置くと、その中にもう一つ `.toolbar` ができる。`display: contents` で箱を消しても、DOM の親子関係と直下セレクタの対象は変わらない。

`root.stop()` は配置したスタンザとルートのチャネル購読を止める。止めた後は新しいルートを作れる。

### 例外の境界:`onError`

```ts
createRoot({ onError: (error, { stanza, phase }) => report(error, { stanza, phase }) });
```

- **起動の中の例外は、呼び出し元に投げる。**`createRoot` と `mount` の中(最初の描画、`connect`)で投げると、置いたものを外して投げ直す。直してから呼び直せる。
- **起動した後の例外は、スタンザごとに閉じ込めて `onError` に送る。**呼び出し元(アクションを呼んだコード、外の値の `set`、ブラウザのイベントの配送)には投げない。`onError` を渡さなければ `reportError`(なければ `console.error`)に送る。`onError` が投げたら、その例外も同じ所に送る。
- **閉じ込める所(`phase`)。**
  - `render`:状態・ストア・props・外の値が変わったあとの描き直し(派生や一覧の関数、重複したキーなど)。そのスタンザの描き直しは例外の所で止まり、DOM は描きかけのまま残る。状態は進んでいる。止まった束縛は、次に描き直すときにやり直す。同じストアを読むほかのスタンザと、状態の `subscribe` の関数には、そのまま知らせる。
  - `subscribe`:`subscribe` の関数。投げても残りの関数は呼ばれる。`use(store).subscribe` の関数の例外は、読んだスタンザのものとして知らせる。
  - `event`:宣言したイベント(`onclick` など)の操作と、`defineHandler` の関数が投げた例外や返した Promise の拒否。途中でルートが交代しても、イベントを受けた時点のルートの `onError` に知らせる。アクションの関数が投げたら、状態は変わらない。
  - `channel`:ルートのチャネルを更新する関数。
  - `start`:一覧の行、条件(`present`)、差し込み口の中身として後から置いたスタンザの起動(`connect` を含む)。その子の要素は置いたまま動かさず、親の描き直しでは起動し直さない。行や条件が外して置き直すと、起動し直す。
  - `command`:命令(`defineCommand`)を受けた関数。投げても残りの受け手は呼ばれる。受けたスタンザの例外として知らせる。
- **`info.stanza` は、例外が起きたスタンザの ID。チャネルやバッチ全体の例外では `"root"`。**
- **`defineTask` の関数の例外は、ここに来ない。**状態の `error` に入り、`fail` の操作に渡る(4 章)。

### 置く:`mount`

既存の命令的なコードが持つ要素や、後からできる要素には、`createRoot` の戻り値の `mount` でスタンザを置く。全体を書き直さずに、少しずつ入れるための入口でもある。

```ts
import { createRoot } from "poetic";
import { Outline } from "./outline.tsx";

const app = createRoot();
const outline = app.mount(Outline, document.getElementById("outline")!, {
  props: {
    headings: headingStore,          // get と subscribe を持つ値(変わったら描き直す)
    jump: (id: string) => editor.jump(id),
    label: "目次",                    // 定数
  },
});
outline.stop();                      // 止めて DOM から外す
```

- **置いたスタンザはルートの `stop()` で一緒に止まる。**
- **置き先は、どのスタンザも描いていない要素か、島(`Island`)の中だけ。**静的な HTML や既存のコードの要素に置くと、末尾に足す。スタンザが描いた要素(根を含む)の中に置くと例外。
- テンプレートと CSS は定義ごとに 1 回だけ作り、`mount` のたびに複製する。同じスタンザを何か所にも置ける。
- テンプレートは `view` の木から `createElement` / `createElementNS` で直接作る(HTML の文字列を経ない)。文字列を解析しないので、Trusted Types のポリシーは要らない。CSP の `require-trusted-types-for 'script'` を付けても、ランタイムの描画は止まらない(止まるのは島への書き込みで、これは `setHTML` か `setTrustedHTML` で渡す)。SVG と MathML の要素は名前空間付きで作る。
- `props` には、関数、定数、変わる値(`{ get(), subscribe(listener, { signal }) }`、`StateView` と同じ形)を渡す。変わる値が知らせたら、そのインスタンスを描き直す。型はスタンザの `Props<…>` から決まる。
- `element` は置いた側(既存のコード)のもの。スタンザはその中に根の要素を足すだけで、外は書かない。開発中の見張りも、スタンザの中だけを見る。
- `signal` を渡すと、中断したときに外す。`stop()` は何度呼んでもよい。

### ストアを作る

`createStore({ initial, actions })` は、複数のスタンザで共有できる状態を作る。アクションは `defineState` と同じく、現在の状態と引数を受け取り、次の状態を返す。

```ts
// editor.store.ts
import { createStore } from "poetic";

export const editorStore = createStore({
  initial: { activeId: null as string | null, dirty: false },
  actions: {
    open: (state, id: string) => ({ ...state, activeId: id }),
    save: state => ({ ...state, dirty: false }),
  },
});
```

```tsx
// status-bar.tsx
import { defineDerived, defineStore, html, type StanzaDefinition } from "poetic";
import { editorStore } from "./editor.store.ts";

export const StatusBar = (): StanzaDefinition => {
  const editor = defineStore(editorStore);
  const view = defineDerived(editor, st => ({ label: st.activeId ?? "(なし)" }));
  return {
    view: html(
      <footer>
        <span>{view.bind.label}</span>
        <button onclick={editor.actions.save} disabled={editor.bind.dirty.not()}>保存</button>
      </footer>
    ),
  };
};
```

- 同じストアを import したスタンザが状態を共有する。読み手は `defineStore(store)` で束縛と操作を取得し、`defineEach` や `defineDerived` の元にもできる。`connect` の `use(storeHandle)` では `get()`・`subscribe()`・`actions` を取得できる。
- ストアが変わると、それを読むスタンザが同期で描き直される。多数の一覧行では、一覧側でストアを読み、行には必要な値を props で渡す。
- ストアの状態はオブジェクトに属する。`use(storeHandle).subscribe()` の購読はスタンザの停止で外れる。`signal` を渡せば先に解除できる。同じストアを使って起動し直すと現在値を読む。

---

## 10. 保存(PoC 1 の仮の方針)

localStorage への保存は、状態を持つスタンザの `connect` で行う。起動時に読んで検証してから `restore` のような操作で入れ、`subscribe` で確定した変更のたびに書く。ドラッグ中の値と保存する値が同じ状態にあるときは、保存する部分だけを `defineDerived` で取り出して購読する。保存した値は外部からの入力として、model の関数で検証する。

---

## 11. 確かめ方

```bash
pnpm exec tsc            # 型エラーがないこと
pnpm exec vite build     # ビルドが通ること(静的な index.html を束ねる)
pnpm test           # ライブラリのテスト
```

- 開発サーバー(`pnpm run serve`)でページを操作し、コンソールに `[stanza] … 描き直し以外で DOM が変わりました` が出ないこと。数は `window.__stanza.violations` で見られる。
- テンプレートは `import { checkView } from "poetic/test"` で検査する。`checkView(App)` は定義関数を評価し、`connect` を呼ばずに描画の制約を確かめる。[src/check.test.ts](src/check.test.ts) は Vite で例の TSX を読み込み、公開しているスタンザを検査している。
- Node の `--test` は `.tsx` を読めない(JSX を変換しない)。Node で動かすテストは `.model.ts` などの `.ts` を import する。
- Poetic 自体のテスト(happy-dom の道具、実際のブラウザでのテスト)は [TESTING.md](TESTING.md)。

型エラーや描画エラー(定義を初めて描くとき、`createRoot` / `mount` で投げる例外)を、`as any`、`@ts-ignore`、`as unknown as` で黙らせてはいけない。取っ手に操作がないからといって、`unsafeElement` や `event.target` で書いてもいけない。規則に合う書き方に直す。
