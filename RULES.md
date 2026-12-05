# stanza の書き方

stanza は、HTML・CSS・振る舞いを 1 つの TSX にまとめる単位である。Vite のプラグインがファイルを HTML、CSS、ブラウザ向けの JS に分ける。ブラウザで動くのは、ビルドした静的な HTML と、状態を data-* 属性と CSS 変数に書き込む小さな JS だけである。

この文書は、スタンザを書く人のための規則をまとめたもの。ライブラリは `src/`(`import … from "poetic/stanza"`)。

---

## 1. 守るべき不変条件

1. **JS は DOM の構造を作らない。**構造はすべて `html(…)` に書き、ビルドで静的な HTML になる。`createElement`、`innerHTML`、`append` で要素を作ってはいけない。
2. **表示は状態だけで決まる。**状態はスタンザの中(`useState`)にあり、DOM は書き込むだけの写しである。DOM から状態を読み戻さない。
3. **見た目は CSS が決める。**JS は `style` を直接書かない。状態はチャネル(data-* と CSS 変数)を通して CSS に渡す。
4. **DOM を書くのはランタイムだけ。**属性・テキスト・構造・スタイルは、状態からランタイムが描く。`connect` が要素に対してしてよいのは、聞く(イベント)・測る(位置や大きさを読む)・ブラウザが持つ状態(フォーカス、選択、フォームの値、`<dialog>` の開閉、ポインタの捕捉)を動かすことだけ。`use(refs)` が生の要素ではなく取っ手を返すのはこのため(8 章)。開発中は、描き直し以外の DOM の変化をランタイムが見つけて知らせる。

---

## 2. ファイル

| ファイル | 中身 |
|---|---|
| `xxx-model.ts` | 状態の型、初期値、遷移(`(state, ...args) => state` の純粋な関数)。DOM を知らない |
| `xxx.channel.ts` | チャネル(状態を data-* と CSS 変数に写す契約) |
| `xxx.stanza.tsx` | スタンザ。1 ファイルに複数置いてよい |
| `index.page.tsx` | ページ。`index.html` と起動処理の代わり。default export |

ファイルの最上位に置いてよいのは、import、チャネルの定義、スタンザの定義、純粋な補助関数だけ。最上位で DOM、`window`、`localStorage` に触ってはいけない(ビルド時に Node で評価されるため)。

---

## 3. スタンザの形

```tsx
import { Stanza } from "poetic/stanza";
import { themeChannel } from "./theme.channel.ts";   // Channel("theme", { mode: oneOf(["light", "dark"], { default: "light" }) })
import * as model from "./theme-model.ts";           // initial = { dark: false }, actions = { toggle: st => ({ ...st, dark: !st.dark }) }

export const ThemeSwitch = Stanza(({ useState, useRef, write, html, css, connect, expose }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const button = useRef("button");

  write(themeChannel, state, st => ({ mode: st.dark ? "dark" : "light" }));

  html(
    <div class="theme-switch">
      <button type="button" aria-pressed={state.bind.dark} onClick={actions.toggle} ref={button}>暗くする</button>
    </div>
  );

  css`
    :scope { display: flex; }
    ${themeChannel.is("mode", "dark")} button { background: #111; color: #eee; }
  `;

  connect(({ use, signal }) => {
    use(button).addEventListener("focus", () => { /* … */ }, { signal });
  });

  return expose(({ use }) => {
    const current = use(state);
    return { isDark: () => current.get().dark };
  });
});
```

- `Stanza(fn)` は**最上位の `const` に直接代入する**(`export const X = Stanza(…)`)。関数の中や条件の中で作ってはいけない(ビルドエラー)。
- スタンザの ID はプラグインが「ファイルのパス#変数名」から決める。ID を自分で書かない。ID を localStorage のキーなどに使わない。
- **定義関数は、初めて使われるときに 1 回だけ動く**(モジュールを読み終えた後。そのため `html` の中で、後ろで定義したスタンザや自分自身を置ける)。React の関数コンポーネントのように描画のたびに動くのではない。定義関数の中では宣言と登録だけを行い、DOM には触らない。インスタンスごとの処理は `connect` と `expose` の中に書く。
- 定義関数が return した後に道具を呼ぶと例外になる(`setTimeout` の中から `html(…)` を呼ぶなど)。

---

## 4. 道具

### 4.1 名前の規則

- **`use` で始まる道具は、後から参照する値(ハンドル)を宣言する**:`useState`、`useRef`、`useEach`、`useDerive`、`useItem`、`useNeeds`。宣言(`useXX`)は、`connect` と `expose` の中で `use(xx)` すると実体になる。
  - **React のフックではない。**定義関数の最上位で `const` に代入する宣言で、定義のときに 1 回だけ動く。条件の中、関数の中、`connect` の中で呼ぶとビルドエラーになる。
- **接頭辞のない動詞の道具は、その場で登録する**:`write`、`html`、`css`、`connect`。
- `expose` は API を公開する出口。

### 4.2 一覧

| 道具 | 書き方 | 意味 |
|---|---|---|
| `useState` | `const [state, actions] = useState(initial, { name: fn })` | 状態と、それを変えるアクションを組で宣言する。`fn` は `(state, ...args) => 新しい state` の純粋な関数。状態を変えられるのはアクションだけ |
| `useRef` | `const button = useRef("button")` | マークアップの要素への参照を 1 つ宣言する。引数はタグ名の文字列。名前は変数名からプラグインが差し込む。`use(button)` は生の要素ではなく取っ手を返す(8 章)。`useRef(Island)` は島への参照で、`use(body)` は生の要素(8 章) |
| `useNeeds` | `const deps = useNeeds()` | 置き場所の属性で受け取る依存を宣言する(8 章) |
| `useEach` | `const rows = useEach(state, st => items, item => item.id)` | 状態から一覧の項目を作る。第 3 引数はキー(5 章)。`use(rows)` で行の要素を引く(8 章)。一覧の行に置かれたスタンザは、状態の代わりに `useItem` の項目から作れる(`useEach(item, it => it.children, c => c.path)`)。受け取った値からも作れる(`useEach(deps, d => d.rows, r => r.id)`) |
| `useDerive` | `const view = useDerive(state, st => ({ … }))` | 状態から計算した値を宣言する。`view.bind.x` で束縛する(5 章)。状態の代わりに、項目(`useDerive(item, …)`)、受け取った値(`useDerive(deps, …)`)からも計算できる。`use(view)` で `get` と `subscribe`(描き直した後、浅く比べて変わったときに呼ばれる) |
| `useItem` | `const item = useItem<Shortcut>()` | 一覧の行に置かれたスタンザが、その行の項目を受け取る(8 章) |
| `write` | `write(channel, state, st => ({ … }))` | 状態をチャネルに写す。チャネルのキーをすべて返す |
| `html` | `html(<div>…</div>)` | マークアップを登録する。1 回だけ |
| `css` | `` css`…`) `` | CSS を登録する。自分の領域にだけ効く(6 章)。関数はビルド時にだけ呼ばれる |
| `connect` | `connect(({ use, signal, borrow, unsafeElement }) => { … })` | ブラウザでの命令的な処理(8 章) |
| `expose` | `return expose(({ use }) => ({ … }))` | 他のスタンザに API を公開する。公開しないなら return しない |

書く順序:ハンドル(`useItem` → `useNeeds` → `useState` → `useDerive` → `useRef` → `useEach`)→ `write` → `html` → `css` → `connect` → `return expose`。

- **状態とアクションは必ず組で宣言する。**アクションのない状態は定数で、アクションは状態なしに作れない。
- **単数か複数か**:アクションは 1 つの状態に対する遷移の集まりなので、まとめて宣言する。ref は要素ごとに型が違うので、1 つずつ宣言する。
- **モデルのファイルは、遷移を `actions` としてまとめて export する**(`export const actions = { toggle, resize, … }`)。スタンザは `useState(model.initial, model.actions)` と書く。モデルを作るほどでない小さいスタンザは、その場で遷移を書く(`useState({ recording: false }, { start: () => ({ recording: true }) })`)。

### 4.3 ハンドルの 2 つの顔

ハンドルは、定義関数の中では**宣言**として、`use` した後は**実体**として使う。

| ハンドル | 宣言として(`html` の中など) | 実体として(`use(handle)` の戻り値) |
|---|---|---|
| `state` | `state.bind.open`(属性の値に書く) | `get()`、`subscribe(fn, { signal })`。読むだけで、`set` はない。`subscribe` は登録したときには呼ばれないので、今の値が要るなら `get()` で読む |
| `actions` | `actions.toggle`(`onClick` などに書く) | `toggle()`、`resize(320)`(呼び出し) |
| `button`(`useRef`) | `ref={button}`(タグ名が一致する要素にだけ書ける。違えば型エラー) | 要素の取っ手(生の要素ではない。8 章) |
| `rows`(`useEach`) | `rows.map(row => …)` | `element(key)`、`ref(key, rename)`、`keyOf(event, rename?)` |
| `deps` | — | 親から渡された値 |
| 置いた子のスタンザ | `<Child />` | 子が `expose` した API |

`use` は `connect` と `expose` の引数で受け取る。定義関数の中で `state.get()` のような実体の操作はできない。

---

## 5. マークアップ(`html`)

- JSX は**正しい TSX**で書く。属性名は HTML のまま(`class`、`tabindex`、`aria-*`)。
- 属性に書けるのは**直列化できる値だけ**:文字列、数値、真偽値、`state.bind.xxx`(状態の束縛)。関数やオブジェクトは書けない。
- **`style` 属性は書けない。**見た目は `css` に、値はチャネルで渡す。
- **イベント**:`onClick={actions.toggle}` のように、`useState` で宣言したアクションだけを書ける。**引数の要る操作はそのままでは書けない**(`onClick={actions.resize}` は型エラー)。引数が 1 つで、その値が束縛にあるなら `.with(…)` で渡す:`onClick={actions.select.with(row.bind.id)}`。値はイベントのときに引く。置き場所で受け取った関数(`useNeeds`)も同じように書ける:`onClick={deps.select.with(item.bind.path)}`。それ以外(入力の値、現在時刻、乱数)は `connect` から呼ぶ。`.with` に渡せる引数は 1 つだけなので、引数の組み合わせで振る舞いが変わる操作(`open(id, { pin })`)は、操作を分ける(`open` と `openPinned`)。イベント名は `on` + 大文字始まり(`onClick`、`onDblClick`、`onKeyDown`)。泡立たないイベント(`onFocus`、`onBlur`、`onMouseEnter` など)も書ける(ランタイムが捕獲段階で受ける)。
- **参照**:`ref={button}`。`useRef("button")` で宣言したものは `<button>` にしか付けられない(型エラー)。
- **束縛**:`aria-pressed={state.bind.open}` のように、状態のキーを属性に結び付ける。`aria-*` と `data-*` は `"true"` / `"false"`、それ以外の真偽値は属性の有無になる(`hidden={state.bind.closed}`)。
- **比べる・反転する**:束縛は値ではないので、`===` や `!` は使えない(`===` は型エラー、`!` はビルドエラー)。`x.bind.kind.is("doc")` で等しいか、`x.bind.active.not()` で反転した真偽値の束縛になる。属性、テキスト、条件のどこにでも書ける(`hidden={item.bind.active.not()}`)。`is` の引数は束縛の型で縛られる(`"pdf"` のような範囲外の値は型エラー)。それ以上の計算は `useDerive` で値にする。
- **条件で出し入れする**:`{state.bind.open && <ul>…</ul>}` と書くと、条件が true の間だけ要素を DOM ごと置く(React と同じ)。右がスタンザなら `<X present={…} />` と同じ。
  - `{item.bind.kind.is("image") ? <ImageView /> : <DocView />}` と三項演算子でも書ける(条件と反転した条件の 2 つになる)。片方は `null` でよい。種類が 3 つ以上なら、`.is(…) &&` を並べる。
  - 左(三項演算子の条件)は束縛か、`.is(…)` / `.not()` を付けた束縛だけ。`||` は使えない(ビルドエラー)。
  - 右のスタンザには `active` も付けられる(DOM があるのは条件の間、動くのはさらに `active` の間):`{item.bind.kind.is("image") && <ImageView active={item.bind.active} />}`。
  - 外すと、中のスタンザのインスタンスは捨てられる。置き直すと初期状態から。
  - 見せる/隠すだけなら、CSS か `hidden={…}` で書く(DOM と状態が残る)。
- **テキストの束縛**:`<span>{state.bind.x}</span>`。束縛は**要素のただ 1 つの子**にする(他のテキストや要素と並べるとビルドエラー)。
- **一覧**:`useEach` で宣言し、`<ul>{rows.map(row => <li>…</li>)}</ul>` と書く。
  - `rows.map(…)` は要素のただ 1 つの子にする。行は根の要素を 1 つにする。
  - 行の中では `row.bind.x` で項目に束縛する。`row.bind` はその `map` の中でだけ使える。
  - 行はキーで使い回される。並べ替えても同じ要素が動くので、フォーカスや入力中の値が残る。新しいキーの行だけテンプレートを複製する。
  - 項目には、行に写す値をすべて入れる(選択中か、星付きかなど)。行の見た目は `data-*` に束縛して CSS で決める。行ごとに要素を出し入れしない(名前の変更中の入力欄も、最初から置いて CSS で出し分ける)。
  - 行の根にはスタンザを置ける(`rows.map(() => <X />)`。8 章の attach)。同じスタンザの中で一覧を入れ子にはできない。入れ子にするときは行をスタンザにし、その中で一覧を作る。
  - **再帰**:行のスタンザは、自分の一覧の行に自分自身を置ける(ファイルツリー)。そのときは、TypeScript が型を推論できないので、`export const TreeNode: StanzaValue<void, Needs> = Stanza(…)` と型を書く。
  - 行の中にも `ref={rename}` を書ける。行ごとにあるので、`use(rename)` ではなく `use(rows).ref(key, rename)` で引く(`use(rename)` は例外になる)。
  - 1 つの要素に置ける一覧は 1 つ。2 種類の一覧(ペインと境界線など)は、別々の要素に置いて重ねる。
- **要素ごとの数値(位置や大きさ)は `data-*` に束縛し、CSS の型付きの `attr()` で読む**:`data-x={row.bind.x}` と `left: calc(attr(data-x type(<number>), 0) * 100%)`。`style` は書けない。型付きの `attr()` は Chrome 133 以降のみ(他のブラウザは未確認)。
- **状態の初期値に、現在時刻や乱数を使わない。**初期値はビルドでも評価され、HTML に書き出される。時刻や乱数は `connect` で決めて操作の引数に渡す。
- **スタンザの `html` は根の要素を 1 つにする**(断片 `<>…</>` で複数の要素を並べない)。
- **派生した値**:状態から計算した値(条件、表示用の文字列)は `useDerive` で宣言し、`view.bind.x` で束縛する。テキスト、属性、`.with(…)` の引数、`active` / `present` に使える。`connect` で `textContent` を書かない。
- **子のスタンザは `<Child />` と置くだけで動く。**同じスタンザを何か所に置いてもよい(条件の両側も可)。何か所かに置いたものを後から指すときは、`const left = useRef(Note)` と宣言して `<Note ref={left} />` と付ける(8 章)。子に渡せる属性は `ref`、`active` / `present` と、子が `useNeeds` で宣言した依存だけ。子要素(children)は、子が `<Slot />` を持つときだけ渡せる(8 章)。
- **フォーカス**:状態から決まるフォーカスは `focus={pane.bind.active}` と束縛する。値が false から true になったときに、その要素へフォーカスを移す(すでに中にフォーカスがあれば動かさない)。属性は書かない。最初の描画では動かさず、後から複製した行では動かす。

---

### 5.1 描き直しは同期

状態を変えると、その場で描き直す。**操作から戻った時点で、DOM は新しい状態に揃っている。**`subscribe` の関数も、描き直した後に最後の値で呼ばれる。待つ(`queueMicrotask`、`requestAnimationFrame`)必要はない。

```ts
const id = String(current.get().nextId);
live.add(Date.now());
lines.ref(id, main)?.focus();   // 新しい行はもうある
```

- まず宣言で書けないかを考える(`focus={…}` の束縛など)。`connect` で要素に触るのは、宣言で言えないもの(入力欄に今の値を入れて全選択する、測ってから決める)だけにする。
- 描き直しの最中に状態が変わったら、終わってからもう一度描く。描き直しと `subscribe` の中で状態を変え続けると例外になる。
- 1 つのイベントで操作を何度も呼ぶと、その回数だけ描き直す。
- **例外:ブラウザが描き直しの前の DOM を必要とするとき**は、1 フレーム遅らせてよい。`dragstart` でドラッグ中の印(半透明など)を付けると、ブラウザがドラッグ像を撮る前に描き直されて、像まで半透明になる。この場合は `requestAnimationFrame(() => live.dragStart(id))` と、操作の呼び出しを遅らせる(遅らせるのは操作で、DOM を直接書かない)。

## 6. CSS(`css`)

スタンザの `css` は、プラグインが `@scope` で包む。**自分の領域にだけ効き、子のスタンザの中身には効かない。**

```css
@scope ([data-stanza="<このスタンザの ID>"]) to (:scope [data-stanza] > *, :scope [data-slot] > *) { /* 書いた CSS */ }
```

- **根の要素は `:scope` で指す。**スコープの中のセレクタは根の子孫にしか一致しないので、根の要素のクラス(`.sidebar { … }`)では指せない(ビルドエラー)。`:scope { … }` か `&.sidebar { … }` と書く。
- **自分の中の要素は、そのままクラスやタグで指す**(`.resizer`、`ul`)。クラス名は他のスタンザと衝突しない。
- **子のスタンザの根の要素は、親が配置できる**(`grid-column`、`margin` など)。子の中身には届かない。親と子が子の根の要素に同じ詳細度で指定したら、子が勝つ。中身の見た目は子が決め、置き場所は親が決める。
- **`html`、`body`、`:root` はスタンザの CSS で指せない**(ビルドエラー)。文書全体の見た目(`body` の grid、ドラッグ中のカーソルなど)はページの `css` に書く。ページの `css` も同じように包まれ、ページの根(`<html>`)は `:scope` で指す。
- **チャネルの状態は `channel.is(key, value)` で書く。**単独で書けば自分の根の要素、後ろに子孫セレクタを続ければ自分の中の要素を指す。

```css
${layoutChannel.is("dense", true)} { gap: 4px; }               /* 根の要素 */
${layoutChannel.is("dense", true)} .item { padding: 2px; }     /* 自分の中の要素 */
```

**children の中身**(8 章)は、DOM の上では枠の中にあるが、見た目は書いた側が決める。

```css
/* children を渡したスタンザは、枠の中にある自分の差し込み口にもスコープする */
@scope ([data-stanza="<ID>"], [data-slot-owner="<ID>"]) to (:scope [data-stanza] > *, :scope [data-slot] > *) { … }
```

- **書いた側の CSS は、枠の中の中身に効く**(`.line b { … }`)。チャネルの子孫の形(`${ch.is(…)} .row`)も効く。
- **枠の CSS は、差し込み口の要素までで止まる。**中身には届かない(枠の `button { width: 100% }` は中身のボタンに効かない)。子の根の要素を親が配置するのと同じで、差し込み口の要素は「中身を持たない子」として枠が並べ方を決める。
- **差し込み口の要素は枠のもの。**書いた側の、根を主語にした規則(`:scope { … }`、`&.x { … }`、`${ch.is(…)} { … }`)は差し込み口に当たらない(プラグインが `:not([data-slot])` を付ける)。差し込み口の中では、先祖の位置の `:scope` は差し込み口の要素を指す(`:scope > p` は中身の最上位の `p`)。
- 継承する値(`color`、`font`、CSS 変数)は木に沿って枠から中身へ継承される。枠から中身へ見た目の調整値を渡すなら CSS 変数を使う。

---

## 7. チャネル

チャネルは、状態を data-* 属性と CSS 変数に写す**契約**である。別のファイルに置き、状態を持たない。

```ts
// layout.channel.ts
import { Channel, bool, oneOf, px } from "poetic/stanza";

export const layoutChannel = Channel("layout", {
  mode: oneOf(["list", "grid"], { default: "list" }),   // data-layout-mode
  dense: bool({ default: false }),                       // data-layout-dense
  gap: px({ min: 0, max: 32, default: 8 }),              // --layout-gap
});
```

- 値の範囲:`bool`(属性)、`oneOf`(属性)、`px`(CSS 変数。範囲外は丸めて収める)。
- 書き出される場所は `<html>` 要素(`:root`)。属性は `data-<チャネル名>-<キー>`、CSS 変数は `--<チャネル名>-<キー>`。
- **CSS からは `channel.is(key, value)`(セレクタ)と `channel.var(key)`(`var()`)で読む。**属性名や変数名を手で書かない。既定値は自動で反映される(まだ書かれていない状態でも既定値として一致する)。`is()` の書き方は 6 章。
- **1 つのチャネルに `write` できるスタンザは 1 つだけ**(ビルドエラー)。他のスタンザやページは CSS で読むだけ。
- JS からチャネルを読んではいけない。他のスタンザの状態は、そのスタンザの `expose` した API で知る。

### 一時的な書き込み:`borrow`

ドラッグ中のように、確定していない値をチャネルに書きたいときは、`connect` の `borrow` で借りる。

```ts
const lease = borrow(layoutChannel, "gap");   // 借りている間、write はこのキーに書かない
lease.set(12);                              // 直接書く
lease.release();                            // 返すと、write が確定した状態の値で上書きする
```

借りられるのは自分が `write` しているチャネルだけ。同じキーを二重に借りると例外になる。`signal` が切れると自動で返る。

- **チャネルの欄の途中の値は、状態に入れずに `borrow` で書く。**状態を変えると、保存や購読に途中の値が流れる。確定したら操作で状態に入れてから返す。
- `borrow` が使えるのはチャネルの欄だけ。チャネルに乗らない値は、途中でも操作で状態を変えてよい。一覧の行ごとの値(04 のペインの位置)や、行の見た目のための一時的な印(05 のドラッグ中の `data-dragging` / `data-drop`)がそうである。
  - 一時的な印は、保存する部分と分けて持つ(`{ tabs, drag }` の `tabs` だけを保存する)。
  - 印は空の属性の付け外しではなく、値で束縛する(`data-drop="none" | "before" | "after"`)。CSS は値で書く。

---

## 8. connect と子のスタンザ

`connect` の相手は、自分の DOM とブラウザの API。道具は `use`、`signal`、`borrow`、`unsafeElement`。書くのは、連続するジェスチャー、ポインターの捕捉、`focus()` などのブラウザの API、Observer、タイマー、`fetch`、グローバルなキー、保存。子のスタンザの DOM には触らない。子への依存は、置き場所の属性で渡す(下の「依存」)。

- `connect` のリスナーや購読には、必ず `{ signal }` を付ける(取っ手の `addEventListener` は、`signal` がないと例外)。

### 要素の取っ手

`use(ref)` と `use(rows)` が返すのは、見た目を作らない操作だけを持つ取っ手。型は `useRef` のタグ名で決まる。

| 取っ手 | 操作 |
|---|---|
| すべての要素 | `addEventListener`(`signal` 必須)、`focus`、`blur`、`scrollIntoView`、`getBoundingClientRect`、`setPointerCapture` / `releasePointerCapture` / `hasPointerCapture`、`contains` |
| `input`、`textarea` | 上に加えて `value`、`selectionStart` / `selectionEnd`(読むだけ)、`select()`、`setSelectionRange()`(`input` は `checked` も) |
| `select` | 上に加えて `value` |
| `dialog` | 上に加えて `showModal()`、`close()`、`open`(読むだけ) |

- `textContent`、`setAttribute`、`classList`、`querySelector`、`parentElement` はない。表示は束縛で書き、別の要素は `ref` を付けて引く。
- **一覧の行**は `use(rows)` で引く:`element(key)` は行の根、`ref(key, rename)` は行の中の ref。イベントがどの行で起きたかは `keyOf(event)`、どの行のどの ref かは `keyOf(event, rename)`(その ref の中で起きたときだけキーを返す)。
- **フォームの値はブラウザが持つ。**入力中の値を状態に写さない。始めるときに `value` を入れ、確定のときに読んで操作に渡す。
  - **入力中の値から計算した表示**(文字数、頻出語)は、`input` のリスナーで `value` を読んで計算し、**結果だけ**を操作で状態に入れてよい。値そのものは状態に入れない。
  - 数の決まった入力欄(エディタ A と B)は、`useRef("textarea")` を欄の数だけ書く。初めの値はマークアップに書いてよい(`<textarea>{model.texts.a}</textarea>`)。
  - 一覧の行の入力欄に初めの値を入れるときは、`connect` で `use(rows).ref(key, field).value = …` と入れる。行の項目をテキストとして束縛しない(ユーザーが入力した後は効かない)。
- `event.target` は生の要素なので、書けてしまう。書かない。行や ref を知りたいときは `keyOf` を使う。
- 生の要素がどうしても要るとき(`MutationObserver` で観察する)は `unsafeElement(handle)` で取り出す。読むだけに使う。書けば開発中に知らせが出る。
- **開発時の見張り**:描き直し以外で DOM が変わると、スタンザの ID を付けて `console.error` に出し、`window.__stanza.violations` にスタンザごとの数を数える。`<dialog>` / `<details>` の `open` はブラウザが書くので数えない。本番の束には入らない。
### 島:`Island`

外のライブラリ(コードエディタ、地図、リッチテキスト)や `contenteditable` のように、**ランタイム以外が DOM の構造を作る部分**は、島に置く。

```tsx
import { Island } from "poetic/stanza";

const body = useRef(Island);

html(
  <div class="editor">
    <Island ref={body} class="body" contenteditable="true" role="textbox" aria-label="本文" />
  </div>
);

connect(({ use, signal }) => {
  const el = use(body);                                   // 生の HTMLElement
  el.innerHTML = sanitize(use(deps).body);                 // 中は自由に書いてよい
  el.addEventListener("input", () => use(actions).edited(count(el)), { signal });
  use(save).addEventListener("click", () => use(deps).commit(sanitize(el.innerHTML)), { signal });
});
```

- `<Island />` は `<div data-island>` になる。中身はビルドで書かれず、空で始まる。
- **島の中はランタイムの外。**ランタイムは中を描かず、開発時の見張りも数えない。`use(body)` は取っ手ではなく生の要素を返し、中の要素は何をしてもよい(外のライブラリを `new Editor(el)` で作る、`innerHTML` を書く)。島の外の要素は、これまでどおり書いてはいけない。
- 島に書けるのは `ref`(必須)と、束縛でない属性(`class`、`contenteditable`、`aria-*` など)だけ。束縛、イベント、`focus`、子要素は書けない(型エラーかビルドエラー)。島そのものの属性も外のライブラリが書きうるからである。イベントは `connect` で `el.addEventListener` する。
- **境界の約束**:中から外へは、イベントを受けて**結果だけ**をアクションで状態に入れる(文字数、書式、確定した中身)。入力中の中身は島が持つ(フォームの値と同じ)。外から中へは、`connect` で `get` と `subscribe` を読んでライブラリに渡す。
- 島はスタンザや一覧の行の根にはできない(要素で包む)。**条件で出し入れする要素(`{x && <div>…</div>}`)の中にも置けない**(置き直したときに `connect` が動き直さず、空のままになる)。出し入れするときは、島を持つスタンザを条件で置く(`{open && <Editor />}`)。外すと `signal` が切れるので、そこでライブラリを破棄する。
- 一覧の行の中の島は `use(rows).ref(key, body)` で引く(生の要素)。
- スタンザの `css` は島の中にも効く(`.body p { … }`)。外のライブラリが持つ大域の CSS は、ページに置く。
- 保存した HTML などの文字列を島に入れるときは、スクリプトになりうるものを外す。
- HTML の文字列を表示するだけでも島を使う(束縛はテキストしか書けない)。

- **単発のクリックやキーは `connect` ではなく、アクションと `onClick` で書く。**依存(`useNeeds`)で受け取った関数も `onClick={deps.x}` と書ける。受け取ったスタンザの API を呼ぶ操作は、`connect` のリスナーで書く。
- 子の DOM に触りたくなったら、子が `expose` した API を呼ぶ。
- 動く順序:子(依存される側が先)→ 自分の最初の描画 → `connect` → `expose`。

### 依存:`useNeeds` と置き場所の属性

```tsx
import type { Api, StanzaTools } from "poetic/stanza";
import type { Sidebar } from "./sidebar.stanza.tsx";

// 依存の型は、定義関数の引数の型注釈で決める
export const Header = Stanza(({ useNeeds, html, connect }: StanzaTools<{ sidebar: Api<typeof Sidebar> }>) => {
  const deps = useNeeds();
  // …
  connect(({ use, signal }) => {
    const { sidebar } = use(deps);
  });
});
```

親は、子を置くところで属性として渡す。属性の型は、子の `useNeeds` の型から決まる。

```tsx
<Header sidebar={Sidebar} />
<AppearancePanel settings={state} setMode={actions.setMode} />
{rows.map(() => <ShortcutRow setCombo={actions.setCombo} />)}
```

| 子の型 | 渡すもの | 子が受け取るもの |
|---|---|---|
| 関数 | 自分のアクション(`actions.x`、`actions.x.with(row.bind.id)`)、または自分が受け取った関数(`deps.x`。子にそのまま渡す) | その関数を呼ぶ関数 |
| `StateView<S>` | 自分の状態(`state`) | 読むだけの状態(`get`、`subscribe`) |
| `Api<typeof X>` | 同じ親に置いたスタンザ(`X`) | その API。止まっている間は `undefined`。依存される側が先に動く |
| 文字列、数、真偽値、`null` | その値、または自分の束縛(`title={item.bind.title}`、`fontSize={state.bind.fontSize}`、`deps.bind.x`) | その値。束縛なら、値が変わったときに子も描き直す |
| オブジェクト | 自分の束縛(`doc={row.bind.doc}`、`doc={cur.bind.doc}`、`doc={deps.bind.doc}`) | そのオブジェクト。子は `deps.bind.doc.bind.title` と欄を束縛する |

- 渡せるのはこの 5 つだけ。依存はビルドで `data-stanza-needs` に書き出され、ランタイムがそこから組み立てる(クロージャは渡せない)。
- 他のスタンザのハンドルや、自分自身は渡せない(ビルドエラー)。
- `useNeeds` を宣言したのに属性がない、宣言していないのに属性がある、はどちらもビルドエラー。
- **受け取った値をマークアップで束縛する(props)**:`<span>{deps.bind.title}</span>`、`<img src={deps.bind.src} />`、オブジェクトなら欄まで下りて `{deps.bind.doc.bind.title}`(途中が `null` なら空)。`connect` では `use(deps).title` で今の値を読める(読むたびに親の値を引く)。
- 受け取った値から計算するときは `useDerive(deps, d => ({ … }))`。変わったことを `connect` で知るには、その派生の値を `use(view).subscribe(…)` する。
- 条件(`present`)の中に置いても、型から `null` は外れない。親の束縛が `Doc | null` なら、子も `doc: Doc | null` と受け取る。

### 描き直しの差分

親が描き直したとき、子(一覧の行のスタンザと、束縛を受け取った子)は**入力が変わったときだけ**描き直す。入力は、行の項目の各欄と、束縛で受け取った各値で、`Object.is` で比べる(浅い比較)。

- **モデルは、変えていないオブジェクトをそのまま返す。**変えた項目だけ `{ ...doc, title }` と作り直す。すべてを作り直すと(`docs.map(d => ({ ...d }))`)、すべての子が描き直される(型でもビルドでも止まらない)。
- 一覧の項目は、描くたびに作り直してよい(`docs.map(doc => ({ id: doc.id, doc, selected }))`)。欄が同じなら同じとみなす。
- 開発時は `window.__stanza.renders` にスタンザごとの描き直しの回数が出る。

### 子要素:children と `Slot`

置かれた側に `<Slot />` があれば、置く側は子要素(children)を渡せる。中身を知らない枠(開閉する枠、カード、ダイアログの枠)を、中身を変えて使い回すためのもの。

```tsx
// 枠:中身を知らない
export const Collapsible = Stanza(({ useNeeds, useState, html, css }: StanzaTools<{ title: string }>) => {
  const deps = useNeeds();
  const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });
  html(
    <section data-open={state.bind.open}>
      <button type="button" onClick={actions.toggle}>{deps.bind.title}</button>
      <Slot class="body" />
    </section>
  );
  css`:scope[data-open="false"] .body { display: none; }`;
});

// 置く側:中身を書く
html(
  <div>
    <Collapsible title="カウンター">
      <p>回数:<b>{state.bind.count}</b></p>
      <button type="button" onClick={actions.inc}>+1</button>
      <Counter value={state.bind.count} reset={actions.reset} />
    </Collapsible>
  </div>
);
```

- **中身の持ち主は書いた側(置いた側)。**DOM の上では枠の中に入るが、中の束縛・イベント・一覧・ref・置いたスタンザは、すべて書いた側のもの。上の `state`、`actions`、`<Counter>` の依存は、置いた側のものである。React で children が書いた側の値を閉じ込めるのと同じ。
- 枠は中身に何も渡さないし、中身から何も受け取らない。枠が中身に値を渡したくなったら、それは children ではなく依存(`useNeeds`)で受け取る子にする。
- `<Slot />` は `<div data-slot data-slot-owner="置いた側の ID">` になる。書けるのは `class` だけ。中身の並べ方(`display: grid`、`gap`)は、枠がこの要素に書く。
- `<Slot />` は 1 つのスタンザに 1 つだけ。**条件で出し入れする要素と一覧の行の中には置けない**(出し入れは、置いた側が中身に条件を書くか、枠を条件で置く)。置いたスタンザの children の中にも書けない(差し込み口を先へ渡せない)。どれもビルドエラー。
- `<Slot />` のないスタンザに子要素を渡すとビルドエラー。`<Slot />` があって子要素を渡さなければ、空の差し込み口になる。
- children を渡したスタンザに `active` は付けられない(中身の持ち主は置いた側なので、止まる範囲が決まっていない。未決)。`present` と条件(`{x && <Card>…</Card>}`)はよい。外すと、中身に置いたスタンザも止まる。
- 一覧の行のスタンザ(`rows.map(() => <X>…</X>)`)には子要素を渡せない。
- 枠の中に枠を入れ子にしてよい。中身はどの深さでも書いた側のもの。

### インスタンスを指す:`useRef(X)`

```tsx
const editor = useRef(Editor);   // 一覧の行に置いたインスタンス
const draftA = useRef(Note);     // 固定で置いたインスタンス
const draftB = useRef(Note);

html(<div>
  <div class="panes">{panes.map(() => <Editor ref={editor} focus={actions.focus} />)}</div>
  <Note ref={draftA} label="下書き A" />
  <Note ref={draftB} label="下書き B" />
  <DraftTools a={draftA} b={draftB} />
</div>);

connect(({ use, signal }) => {
  use(upper).addEventListener("click", () => {
    use(panes).ref(use(state).get().focused, editor)?.uppercase();   // 行のインスタンスはキーで引く
    use(draftA)?.setText("");                                         // 固定のインスタンス
  }, { signal });
});
```

- `useRef(X)` の `ref` は `<X />` にしか付けられない(型エラー)。同じ ref を 2 か所に固定で付けるとビルドエラー(条件の両側に付けるのはよい)。
- `use(ref)` と `use(rows).ref(key, ref)` は、**いま置かれていて動いているインスタンス**の API を返す。いなければ `undefined`(型も `Api | undefined`)。`present` や行の削除で入れ替わるので、取っておかずに使うたびに引く。
- 一覧の行に付けた ref は `use(rows).ref(key, ref)` で引く。`use(ref)` は例外になる(型では止まらない)。
- 兄弟に渡すときは `a={draftA}` と ref を渡す。何か所にも置いたスタンザを、スタンザそのもの(`a={Note}`)では渡せない(動き始めるときに例外。型とビルドでは止まらない)。
- 子の API はマークアップから呼べない(`onClick` に書けるのはアクションと受け取った関数だけ)。ボタンから子の API を呼ぶときは、ボタンに ref を付けて `connect` で書く。

### 兄弟で状態を共有する

- **分けなくてよいなら、1 つのスタンザにする。**同じ状態から描く部分(エディタ、パネル、ステータスバー)は、使い回さないなら 1 つのスタンザに置くのがいちばん短い。
- 分けるときは、状態を共通の親(ページでもよい)に置き、`settings={state}` と `setMode={actions.setMode}` で子に渡す。兄弟の `expose` を購読させるより、持ち主が 1 つにはっきりする。
- 子が表示に使う値は、状態ごとではなく値の束縛で渡す(`fontSize={state.bind.fontSize}`、子は `deps.bind.fontSize`)。状態ごと渡す(`settings={state}`)のは、子が `connect` で `get()` や `subscribe` を使うときだけ。
- **共有状態の仕組み(Context)はない。**遠い子孫にも、置き場所の依存で渡す。間にあるスタンザは、受け取った依存をそのまま先へ渡せる(`<DocRow select={deps.select} />`)。一覧も受け取った値から作れる(`useEach(deps, d => d.rows, r => r.id)`)。
- 中継が長くなるなら、間のスタンザを枠(children)にできないかを考える。children の中身は書いた側のものなので、枠は何も中継しなくてよい。

---

### 子の寿命:`active`、`present`、一覧の行(attach)

| 書き方 | DOM | 振る舞い(`connect`、`expose`) | 状態 |
|---|---|---|---|
| `<X />` | いつもある | 親と同じ寿命 | 保つ |
| `<X active={view.bind.flag} />` | いつもある | 条件が true の間だけ。false になると `signal` が中断され、`use(X)` は `undefined`。**子孫もすべて止まる** | 保つ |
| `<X present={view.bind.flag} />` | 条件が true の間だけ | 条件が true の間だけ | 外すと捨てる。置き直すと初期状態から |
| `rows.map(() => <X />)` | 行の数だけ | 行ごとのインスタンス | 行ごと |
| `{view.bind.flag && <X />}` | `present` と同じ | `present` と同じ | `present` と同じ |
| `{view.bind.flag && <X active={view.bind.on} />}`、`<X present={…} active={…} />` | 条件が true の間だけ | 条件と `active` が両方 true の間だけ | `present` と同じ |

- 既定は CSS で隠す。`active` は「開いている間だけ購読やタイマーを動かしたい」もの(タブのパネル)に、`present` は「隠しても重い・存在するだけで効く・開くたびに初期状態に戻したい」ものに使う。
- `active` は子孫に伝わる(React の Activity と同じ)。動くのは、自分と祖先の条件がすべて true のときだけ。動かすときは子から、止めるときは親から。
- `active` が false の間も、DOM の束縛と `onClick` などの操作は動く。止まるのは `connect` と `expose` だけ(未決)。
- **一覧の行に置くスタンザ**は `useItem<T>()` で行の項目を受け取り、`item.bind.x` で束縛する。ビルドは項目の値で各行を描く。項目の型 `T` は親の項目と揃える(型では確かめられない)。
  - 行ごとの一時的な状態(記録中かどうかなど)は、そのスタンザの `useState` に持ち、自分の根の要素の `data-*` に束縛する。他から見たければ CSS の `:has()` で読む。チャネルは使わない(チャネルは `:root` に 1 つしか書けない)。
  - 親は `rows.map(() => <X onPick={actions.pick} />)` と置き場所で依存を渡す。全部の行に同じ依存が渡る。どの行かは、行の側が `use(item).get()` で知る(または `actions.pick.with(row.bind.id)` で行ごとの引数を付ける)。

## 9. ページ

```tsx
// index.page.tsx
import { Page } from "poetic/stanza";
import { Header, Sidebar } from "./app.stanza.tsx";

export default Page(({ html, css }) => {
  html(
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <title>…</title>
      </head>
      <body>
        <Header sidebar={Sidebar} />
        <Sidebar />
      </body>
    </html>
  );
  css`body { margin: 0; }`;
});
```

- `html` の根は `<html>`。`<head>` を必ず書く(CSS とスクリプトはプラグインが差し込む)。
- ページには `useNeeds`、`useItem`、`expose` がない。ほかの道具はスタンザと同じ意味で動く。
- 振る舞いのない部分(見出し、説明文)は、スタンザにせずページに直接書いてよい。

---

## 10. 保存(PoC 1 の仮の方針)

localStorage への保存は、状態を持つスタンザの `connect` で行う。起動時に読んで検証してから `restore` のような操作で入れ、`subscribe` で確定した変更のたびに書く。ドラッグ中の値は `borrow` で書くので状態が変わらず、保存も走らない。保存した値は外部からの入力として、model の関数で検証する。

---

## 11. 確かめ方

```bash
npx tsc            # 型エラーがないこと
npx vite build     # ビルドエラーがないこと
```

- 開発サーバー(`npm run serve`)でページを操作し、コンソールに `[stanza] … 描き直し以外で DOM が変わりました` が出ないこと。数は `window.__stanza.violations` で見られる。

型エラーやビルドエラーを、`as any`、`@ts-ignore`、`as unknown as` で黙らせてはいけない。取っ手に操作がないからといって、`unsafeElement` や `event.target` で書いてもいけない。規則に合う書き方に直す。
