# 考察：stanza ― HTML・CSS・JS を 1 つの TSX にまとめる単位

> 問い：Poetic のいちばんの可能性は、状態を data-* と CSS 変数で伝えるところにある。これを文法にまで落とし込めば、ゼロ抽象化でビューの仕組みを定義し直せるのではないか。Vue のように 1 ファイルに HTML・CSS・JS をまとめつつ、TS の言語サービスが効く正しい TSX にできないか。

設計の途中で出た問い:

- `installSidebar()` はただの関数に見える。`install(Sidebar)` なら安心できる。実際の安全性を上げるには、Sidebar の中身はどうなるか
- ファイルの最上位でいろいろやりすぎて規則がない。どこから書き、どの順で書き、どこを飛ばしてよいのか
- 名前の規則を決める前に、役割と意味を性質で分類したい
- 1 ファイルに複数のスタンザを置きたい
- スタンザの ID を引数に取る意味はあるか
- index.html の install 用の DOM もスタンザでビルドすればよいのではないか
- `interactions` は長い。操作以外のことは書かないのか
- `html` に置いた子は `wire` もしなければならないのか
- React の `cond && <X />` のような条件マウントはどうなるか

## 結論

- 単位の名前は **stanza**。`export const X = Stanza(({ … }) => { … })` の形で、HTML(`html`)、CSS(`css`)、振る舞い(`connect`)、公開する API(`expose`)を 1 つの定義関数にまとめる。ファイルは正しい TSX のままで、Vite のプラグインが HTML、CSS、クライアントの JS に分ける。
- 中心は**型付きのチャネル**(`Channel`)。状態を data-* と CSS 変数に写す契約で、名前、値の範囲、既定値を持つ。チャネルに書けるスタンザは 1 つだけ(`write`)。
- 道具は**大文字なら後から参照する値の宣言**(`State`、`Actions`、`Refs`、`Needs`)、**小文字ならその場での登録**(`write`、`html`、`css`、`connect`、`wire`)。大文字の道具は `new` するとエラーになる。
- ハンドルには**宣言の顔**(ビルド時、名前で直列化される)と**実体の顔**(ブラウザで `use` した後)がある。
- 子のスタンザは `html` に**置けば動く**。寿命は `active`(振る舞いだけを止める)、`present`(DOM ごと消す)、`attach`(データの数だけ複製する)で調整する。
- ページは `Page(…)` で書く。道具はスタンザとほぼ同じで、index.html と `main.ts` の代わりになる。

---

## 1. 出発点

### 1.1 なぜ新しい構文か

- `installSidebar()` を `install(Sidebar)` にしたいのは、「Sidebar という定義があり、それを取り付ける」と読めるからだ。ただ、安心できるだけでは足りない。DOM の構造がどこから来るかを、実際に安全にする必要がある。
- 設定オブジェクトで機能を定義する案(`defineFeature({ dom, state, events, … })`)は、`Backbone.View.extend({ events: … })` の時代に戻ったように見えるとして退けた。
- Vue や Svelte の独自形式は、TS の言語サービスの恩恵を受けにくい。JSX は TS が直接扱える。
- JSX とインライン CSS の組み合わせは、HTML・CSS・JS の連携を JS の中に詰め込んだという点で価値があった。Vue は 3 つを意図的に分けたまま 1 ファイルに置いた。stanza は、正しい TSX の中で 3 つを分けて書き、ビルドで分ける。

### 1.2 ゼロ抽象化の意味

ブラウザで動くのは、ビルドされた静的な HTML、1 つの CSS、そしてチャネルに値を書き込むだけの小さな JS である。仮想 DOM も、描画関数の再実行もない。Poetic の原則(状態はクロージャ、DOM は書き込むだけの写し、見た目は CSS が決める)を、構文と型で強制する。

---

## 2. 全体像

```ts
// sidebar.channel.ts:契約だけ。状態も DOM も知らない
import { Channel, bool, px } from "poetic";

export const sidebarChannel = Channel("sidebar", {
  open:  bool({ default: true }),
  width: px({ min: 160, max: 480, default: 240 }),
});
```

```tsx
// sidebar.stanza.tsx
import { Stanza } from "poetic";
import { sidebarChannel } from "./sidebar.channel.ts";
import * as model from "./sidebar-model.ts";

export const Sidebar = Stanza(({ State, Actions, Refs, write, html, css, connect, expose }) => {
  const state   = State(model.initial);
  const actions = Actions(state, { toggle: model.toggle, resetWidth: model.resetWidth, resize: model.resize });
  const refs    = Refs({ resizer: HTMLDivElement });

  write(sidebarChannel, state, st => ({ open: st.open, width: st.width }));

  html(<>
    <aside class="sidebar">…</aside>
    <div class="resizer" role="separator" tabindex={0} ref={refs.resizer} onDblClick={actions.resetWidth} />
  </>);

  css`
    body { grid-template-columns: ${sidebarChannel.var("width")} 1fr; }
    ${sidebarChannel.is("open", false)} :is(.sidebar, .resizer) { display: none; }
  `;

  connect(({ use, signal, borrow }) => {
    const { resizer } = use(refs);
    const live = use(actions);
    let lease: ReturnType<typeof borrow> | null = null;
    let dragWidth: number | null = null;

    resizer.addEventListener("pointerdown", () => { lease = borrow(sidebarChannel, "width"); }, { signal });
    resizer.addEventListener("pointermove", event => {
      if (!lease || !resizer.hasPointerCapture(event.pointerId)) return;
      dragWidth = event.clientX - resizer.getBoundingClientRect().left;
      lease.set(dragWidth);
    }, { signal });
    resizer.addEventListener("pointerup", () => {
      if (dragWidth !== null) live.resize(dragWidth);
      lease?.release();
      lease = null;
      dragWidth = null;
    }, { signal });
  });

  return expose(({ use }) => {
    const live = { state: use(state), actions: use(actions) };
    return { toggle: live.actions.toggle, isOpen: () => live.state.get().open };
  });
});
```

```tsx
// app.page.tsx
import { Page } from "poetic";
import { Toolbar } from "./toolbar.stanza.tsx";
import { Sidebar } from "./sidebar.stanza.tsx";
import { Settings } from "./settings.stanza.tsx";

export default Page(({ html, css, wire }) => {
  html(
    <html lang="ja">
      <head>
        <meta charset="utf-8" />
        <title>Poetic</title>
      </head>
      <body>
        <Toolbar />
        <Sidebar />
        <Settings />
      </body>
    </html>
  );

  css`body { display: grid; … }`;

  wire(({ provide }) => {
    provide(Toolbar, { sidebar: Sidebar });   // Toolbar は Sidebar の API に依存する
  });
});
```

`write` の写しには型が付く。`width` に文字列を返すと型エラーになる。

---

## 3. 役割による分類

名前を決める前に、要素を性質で分けた。

### 3.1 層

| 層 | 意味 | 要素 |
|---|---|---|
| 核 | データと判断。純粋で DOM を知らない | `State`、`Actions` |
| 契約 | 他者が依存する境界 | `Channel`(CSS と他のスタンザに対して)、`Refs`(自分のマークアップに対して)、`expose`(他の JS に対して) |
| 表現 | 静的な出力。ビルド時に HTML と CSS になる | `html`、`css` |
| 振る舞い | 命令的な処理。ブラウザでだけ動く | `connect` |
| 配線 | 子の寿命と依存 | `wire` |
| 枠 | スタンザの成り立ち | `Stanza`、`Page`、`use` |

`Actions` の名前はビルドした HTML に出る(`data-on="click:<ID>.toggle"`)。ただ、相手は同じファイルから作られる HTML なので、外への契約としては扱わない。

### 3.2 返すものの種類

| 種類 | 要素 |
|---|---|
| ハンドルを返す | `State`、`Actions`、`Refs`、`Needs` |
| 登録するだけ | `write`、`html`、`css`、`connect`、`wire` |
| 型付きの出口 | `expose` |

### 3.3 実行される場所

| 場所 | 要素 |
|---|---|
| ビルド時だけ | `html`、`css`、`state.bind`、`Channel` の `is` / `var` |
| 両方(宣言はビルド時、実体はブラウザ) | `State`、`Actions`、`Refs`、`Needs` |
| ブラウザだけ | `connect`、`wire`、`expose` の中身、`use`、`borrow` |

プラグインはこの分類に従って、ブラウザ向けのバンドルからビルド時だけの要素を取り除く。

### 3.4 ハンドルの 2 つの顔

| ハンドル | 宣言の顔(定義関数の中、ビルド時) | 実体の顔(`use` の後、ブラウザ) |
|---|---|---|
| `State` | `state.bind.open`(マークアップでの参照) | `get()`、`subscribe()` |
| `Actions` | `actions.toggle`(マークアップでの名前) | `toggle()`(呼び出し) |
| `Refs` | `refs.resizer`(マークアップの目印) | `HTMLDivElement` |
| `Needs` | 依存の型 | 渡された API |
| 子のスタンザ | `<Child />`(配置) | `use(Child)` で、その子が `expose` した API |

最上位では名前で直列化される参照、`use` の後ではインスタンスの本物の値である。型でも 2 つを分け、宣言の顔には `get` などを持たせない。

---

## 4. 混ざっていた役割をどう解いたか

初めの案には、2 つの役割を兼ねる要素が 4 つあった。

| 要素 | 混ざっていた役割 | 解き方 |
|---|---|---|
| `api` | 公開する API と、定義の締めくくり | 締めくくりは**定義関数の return** に移す。API は省略できる `expose` にする。API がなければ return しない(`Stanza<void>`) |
| `makeChannel` | 契約の形と、状態からの写し方 | 形は別ファイルの `Channel`(状態を持たない契約)。写し方は書き手のスタンザの中の `write` |
| `channel.default` | 契約の既定値を CSS の中で書いていた | 既定値は形に含める。`var()` のフォールバックとセレクタに自動で反映する(下記) |
| `channel.draft` | チャネルの機能なのに、振る舞いの中でしか使えない | `connect` の道具 `borrow` にする |

### 4.1 既定値の書き出し

| 参照 | 書き出される CSS |
|---|---|
| `sidebarChannel.var("width")` | `var(--sidebar-width, 240px)` |
| `sidebarChannel.is("open", true)`(既定値と同じ) | `:root:is([data-sidebar-open="true"], :not([data-sidebar-open]))` |
| `sidebarChannel.is("open", false)`(既定値と違う) | `:root[data-sidebar-open="false"]` |

書き手のスタンザがページにない場合や、まだ一度も書いていない場合でも、CSS は契約どおりに動く。既定値(誰も書いていないときの値、契約の一部)と初期値(書き手が最初に書く値、状態の一部)は別のものである。

### 4.2 書き手は 1 人、借用は一時的

- `write` は 1 つのチャネルにつき 1 か所だけ。ビルド時に重複を検出する。[ownership.md](ownership.md) の「領域ごとに書き手は 1 人」を構文にしたもの。
- `borrow` は一時的な書き込み権の借用である。借りている間、`write` の写しはそのキーに書かない(ドラッグ中に別の理由で描画が走っても、ドラッグ中の値が上書きされない)。`release()` で返すと、`write` が確定した状態の値で上書きする。
- 借りられるのは、自分が `write` しているチャネルだけ。二重に借りたら例外にする。`signal` が切れれば自動で返す。
- チャネルには実体の顔がない。他の JS からチャネルを読む手段は置かない([security.md](security.md) の「DOM を入力として読み戻さない」)。JS どうしは `expose` した API でつなぐ。

---

## 5. 定義の形

### 5.1 コールバック形

```tsx
export const ThemePanel = Stanza(({ State, html, css }) => { … });
```

- **1 ファイルに複数のスタンザを置いてよい。**道具は定義関数の引数なので名前が衝突しない。ハンドルはローカル変数なので、別のスタンザからは字句的に見えない。持ち出された場合に備えて、`use` でハンドルの持ち主も確かめる。
- **同じファイルにあっても特権はない。**つなぎ方は別ファイルの場合と同じ(チャネルの形の共有、`expose` した API、配置)。ファイルはまとめて置く単位で、結びつける単位ではない。
- 最上位に置いてよいのは、import、契約の値(チャネルの形)、スタンザの定義、純粋な補助関数だけ。

退けた案:

| 案 | 退けた理由 |
|---|---|
| 最上位で道具を分割代入する(1 ファイル 1 スタンザ) | 複数置けない。ファイル全体をスコープとして借りているだけ |
| 最上位で `themePanel.html(…)` と持ち主を前に付ける | ハンドルの混在を防げない。段を交互に書けてしまう |
| 1 スタンザならトップレベル、複数ならコールバック | 書き方が 2 通りになる |
| メソッドチェーン | 見通しが悪い |

### 5.2 定義関数は描画関数ではない

- 定義関数は**モジュールを読み込んだときに 1 回だけ**動く(ビルド時に 1 回、ブラウザで 1 回)。React の関数コンポーネントのように描画のたびに動くのではない。
- インスタンスごとの処理は `connect`、`wire`、`expose` の中の `use` から先だけ。
- 定義関数の中では DOM、`window`、`localStorage` に触らない。
- **return した時点で確定する。**それ以降の登録(`setTimeout` の中からの `html(…)` など)は例外にする。

### 5.3 ID は引数に取らない

ID は「モジュールのパス + 代入先の変数名」から、プラグインがビルド時に決めて埋め込む。

```tsx
export const ThemePanel = Stanza(fn);
// ↓ プラグインが変換した後
export const ThemePanel = Stanza("settings.stanza.tsx#ThemePanel", fn);
```

- ID の使い道は、`data-on` の前置き、ref の目印の前置き、ビルド時のレジストリのキー、エラーメッセージ。どれも人が書く必要はない。
- 必ず一意で、変数名とずれない。開発中は読める名前、本番は短いハッシュにできる。
- 代わりに、`Stanza()` は最上位の `const` に直接代入しなければならない。破るとビルドエラー。
- ID はビルドの中だけで安定している。外に保存しない(localStorage のキー、分析のイベント名、E2E のセレクタ)。外から変わらない名前で参照したいものは契約なので、チャネルか API で表す。
- スタンザのファイルはプラグインを通さないと動かない。単体テストは今までどおり model のファイルで書く。

### 5.4 クラスにしない

- 道具をクラスにする(`new State(…)`)と、`new` が「その場で実体を作る」と読め、宣言と実体の区別に逆らう。型の名前として使える利点は、同じ名前の関数と型を並べて宣言すれば手に入る。
- スタンザをクラスにする(`class Sidebar extends Stanza`)と、`this.state` が実体に見えて宣言の顔がなくなり、ビルド時の取り出しも難しくなる。継承による再利用(Backbone の形)と `this` の束縛の落とし穴も戻ってくる。デコレーターは Node の型の除去が扱えない。
- クラスはランタイムの内部(install したときのインスタンス)で使えばよい。

---

## 6. 名前の規則

- **大文字で始まる道具は、後から参照する値を宣言する**:`Stanza`、`Page`、`Channel`、`State`、`Actions`、`Refs`、`Needs`。
- **小文字の道具は、その場で登録する**:`write`、`html`、`css`、`connect`、`wire`。段の中の道具(`use`、`signal`、`borrow`、`provide`、`attach`)と、値の範囲を作る関数(`bool`、`px`、`oneOf`)も小文字。
- 型付きの出口 `expose` は小文字。
- 大文字の道具には同じ名前の型も宣言する(`State` は値としても型としても使える)。
- 大文字の道具を `new` で呼ぶと、`new.target` で検出して `TypeError` を投げる。メッセージにはどの道具かを含める(例:`State は new なしで呼びます: State(initial)`)。型の側では、`strict` なら TS7009 で止まる(TypeScript 7.0.2 で確認)。
- JSX では大文字の名前が部品として扱われる。ハンドルの型は部品の型に当てはまらないので `<State />` は型エラーになり、`<Sidebar />` だけが配置として通る。

`make*`、`define*`、`declare*`、`use*`、名前空間(`$.state`)も検討した。長い、ハンドルと登録を見分けられない、React のフックを連想させる、といった理由で退けた。

---

## 7. 段

### 7.1 段の一覧

| 段 | 種類 | Stanza | Page | 意味 |
|---|---|---|---|---|
| `State` / `Actions` / `Refs` | ハンドル | ○ | ○ | 状態、操作、DOM の目印を宣言する |
| `Needs` | ハンドル | ○ | — | 親から受け取る依存を宣言する |
| `write` | 登録 | ○ | ○ | 状態をチャネルに写す |
| `html` / `css` | 登録 | ○ | ○ | 出力を登録する |
| `wire` | 登録 | ○ | ○ | 子に依存を渡す(`provide`)、データの数だけ子を作る(`attach`) |
| `connect` | 登録 | ○ | ○ | 自分の DOM に振る舞いを付ける |
| `expose` | 出口 | ○ | — | API を公開する |

**同じ名前の道具は、Stanza でも Page でも同じ意味で動く。違いは道具の有無だけで表す。**

書く順序:ハンドル → `write` → `html` → `css` → `wire` → `connect` → `return expose`。正しさに関わるのは「ハンドルは使う前に作る」だけで、残りは読みやすさのための慣習である。

### 7.2 connect に書くもの、書かないもの

`connect` は「ブラウザでインスタンスごとに 1 回、`signal` の寿命の中で動く命令的な処理」の受け皿である。宣言的に書けなかった残りすべてを書く。

| 処理 | 書く場所 |
|---|---|
| 単発のクリックやキー入力 | `Actions` と `onClick={actions.toggle}`(`data-on` になる) |
| 表示の切り替え | `write` → CSS |
| 子の寿命と依存 | `wire` と配置 |
| 保存 | 状態の購読として配線する([persistence.md](persistence.md))。場所は未決 |
| DOM の構造を作る | HTML、テンプレート |
| 連続するジェスチャー、ポインターの捕捉 | `connect` |
| 状態で表せないブラウザの API(`focus()`、`scrollIntoView()`、`showModal()`) | `connect` |
| Observer、`matchMedia`、`fetch`、タイマー、グローバルなキー | `connect` |

名前は `interactions` から改めた。中身の半分は操作ではないからである。`connect` は、Custom Elements の `connectedCallback` や Stimulus の `connect()` と同じく「既存の DOM につながった時点でインスタンスごとに動く」ことを表す。`signal` が切れることが切断に当たる。(`behavior` と比べて未決。下の未決を参照)

### 7.3 connect と wire の違い

| | `connect` | `wire` |
|---|---|---|
| 相手 | 自分の DOM とブラウザの API | 子のスタンザ |
| 立場 | 自分の領域の書き手 | 子の寿命と依存の持ち主 |
| 道具 | `use`、`signal`、`borrow` | `use`、`signal`、`provide`、`attach` |
| 触ってはいけないもの | 子の DOM | DOM そのもの |

迷ったときの判定:

- `provide` か `attach` を呼ぶなら `wire`
- `addEventListener`、Observer、DOM の API を呼ぶなら `connect`
- 子の DOM に触りたくなったら、どちらにも書かず、子が `expose` した API を呼ぶ

---

## 8. 子の扱い

### 8.1 置けば動く

- `<X />` を `html` に置けば、X は親と同じ寿命で動き始める。`install` を別に書く必要はない。同じことを 2 回書かせて一致を検査するより、1 回で済むほうがよい。
- 動き始める順序は**子が先、親の `connect` が後**。外すときはその逆。
- 親の中で配置は 1 回なので、子のスタンザの値をそのままハンドルとして使える。`use(Child)` で子の API が手に入る。
- 配置したスタンザには、今は何も渡せない(実行時の値は直列化できない)。

`install` と `attach` の違いは、以前のノートどおり**寿命と所有者**である([install-vs-component.md](install-vs-component.md))。定義の側は、自分がどう生かされるかを知らない。寿命を決めるのは所有者(親)である。

### 8.2 依存を渡す

```tsx
// toolbar.stanza.tsx
import type { Api } from "poetic";
import type { Sidebar } from "./sidebar.stanza.tsx";   // 型だけを import する

export const Toolbar = Stanza(({ Needs, html, connect }) => {
  const deps = Needs<{ sidebar: Api<typeof Sidebar> }>();
  // …
  connect(({ use }) => { const { sidebar } = use(deps); /* … */ });
});
```

- 親は `wire` の中で `provide(Toolbar, { … })` と渡す。`Needs` があるのに `provide` がなければエラーにする(配置の箇所では TS が止められないので、ビルド時か、動き始めるときに確かめる)。
- 兄弟どうしの依存では、依存の値に**配置したスタンザそのもの**を渡せる(`provide(Toolbar, { sidebar: Sidebar })`)。ランタイムは依存をたどって、依存される側を先に動かす。循環していれば例外にする。
- 型だけを import するので、実装をバンドルに引き込まず、循環も起きない。

### 8.3 寿命と存在の調整

| 子の種類 | 書き方 | DOM | 振る舞い |
|---|---|---|---|
| いつも動く | `<X />` | いつもある | 親と同じ寿命 |
| 見せるか隠すかだけ | CSS(`Channel.is(…)`)、または `hidden={state.bind.x}` | いつもある | 変わらない |
| 条件つきで動く | `<X active={state.bind.flag} />` | いつもある | 状態が true の間 |
| DOM ごと条件つき | `<X present={state.bind.flag} />` | 状態が true の間 | 状態が true の間 |
| データの数だけある | テンプレート + `attach` | 所有者が複製する | 所有者が状態の差分から決める |

- `active` は、設定ダイアログのパネルのように、DOM は最初からあるが、開いている間だけ購読したいものに使う。動いていない子の `use(Child)` は `undefined` を返す(型は `Api | undefined`。[ownership.md](ownership.md) の「ID で借りる」と同じ考え方)。
- `present` は React の `cond && <X />` に当たる。ビルドは X の HTML をその位置に `<template>` として書き出し、true になったら複製して差し込む。`present` は `active` を含む。DOM はビルドが作ったテンプレートの複製なので、「JS は構造を書き起こさない」は保たれる。
- `present` を使うのは、隠しても読み込みが走るもの(`<iframe>`、自動再生の動画)、大きすぎる部分木、存在するだけで効くもの(フォームの `<input>`、`id`、`:has()` の対象)、開くたびに初期状態に戻したいもの、に限る。既定は CSS で隠す。
- `cond ? <A /> : <B />` は、条件を反転させた 2 つの配置で書く。候補が多ければ `oneOf` のチャネルと CSS で書く。

### 8.4 落とし穴:`Binding` を条件式に使う

```tsx
html(<>{state.bind.open && <ThemePanel />}</>);   // 黙って無条件になる
```

`state.bind.open` は値ではなくオブジェクトなので、`&&` の結果はいつも右側になる。TS の型では止められない(`Binding && JSX.Element` の型は `JSX.Element`)。プラグインがビルド時に `html(…)` の中の `&&`、`||`、`? :` を調べ、`Binding` を含んでいればエラーにし、`active` / `present` / `hidden` を案内する。最上位の定数を使った条件は、ビルド時に値が決まるので許す。

---

## 9. Page

| | Stanza | Page |
|---|---|---|
| `html` の根 | 何でもよい | `<html>`(TS の型では確かめられないので、ビルド時に確かめる) |
| 出力 | 親の HTML に展開される | `*.page.tsx` から `*.html` が 1 つできる |
| `signal` の寿命 | 親が与えた寿命 | アプリの寿命(所有の木の根) |
| `Needs` / `expose` | ある | ない |

- index.html と `main.ts` は Page に置き換わる。参照はすべて本物の import になり、名前の変更やファイルの移動はエディタの上で型エラーになる。
- 出力は今と同じ静的な HTML なので、「DOM は最初から HTML に書いてある」という原則は保たれる。変わるのは HTML を書く場所が TSX になることだけ。
- Page を複数書けば HTML も複数出る(MPA。[screen-transitions.md](screen-transitions.md))。
- 失うもの:手で開いて編集できる index.html。プラグインを入れた時点で半分は失っている。

---

## 10. ビルド

### 10.1 プラグインの流れ

1. Page とスタンザのモジュールを Node で評価する(Vite の SSR load)。`Stanza()` が呼ばれるたびに、ID をキーとしてレジストリに HTML と CSS が登録される。
2. Page の `html` から HTML を作る。`<X />` は X の HTML に展開し、`present` の子はテンプレートとして書き出す。`state.bind` は初期値と目印に、`onClick={actions.x}` は `data-on` にする。
3. CSS を 1 つのファイルに集める。配置されていないスタンザの CSS は出さない。
4. 定義関数の中の `` css`…` `` を、同じ意味の `css({ raw: […] }, …)` に書き下す。クライアント向けのバンドルでは、`html(…)` と `css(…)` を標準の tree-shaking で消す(プラグインはコードを取り除かない。ブラウザでは何もしない関数として残る。末尾の「html / css をブラウザで何もしない関数にする」)。
5. `<head>` に CSS の `<link>` とスクリプトを差し込む。

### 10.2 ビルド時に確かめること

- `Stanza()` / `Page()` が最上位の `const` に直接代入されているか
- 1 つのチャネルに `write` しているスタンザが 1 つだけか
- `data-on` の操作の名前が、そのスタンザの `Actions` に必ずあるか
- `Needs` を宣言した子に、親が `provide` しているか
- `html` の中で `Binding` を条件式に使っていないか
- Page の `html` の根が `<html>` か

---

## まとめ

| 論点 | 決めたこと |
|---|---|
| 単位 | `Stanza(fn)`。1 ファイルに複数置ける。ID はプラグインが決める |
| 定義関数 | 読み込み時に 1 回だけ動く。return で確定する |
| 名前 | 大文字は宣言(`new` は例外)、小文字は登録 |
| チャネル | 形は `Channel`(既定値を含む)、写し方は `write`(書き手は 1 人)、一時的な書き込みは `borrow` |
| ハンドル | 宣言の顔と実体の顔。実体は `use` で取り出す |
| 振る舞い | `connect`。宣言的に書けない命令的な処理の受け皿 |
| 子 | 置けば動く。依存は `provide`、寿命は `active` / `present` / `attach` |
| ページ | `Page(fn)`。index.html と `main.ts` の代わり |
| クラス | 使わない(ランタイムの内部では使ってよい) |

---

## 未決

### A. 骨格に関わるもの(試作の前に決めたい)

1. (設定ダイアログで、行ごとのインスタンスはチャネルを使わずに書けた。末尾の節)**チャネルを書く範囲**:`:root` に書くのか、スタンザの根の要素に書くのか。`attach` で複数できるインスタンスが同じチャネルを `:root` に書くと衝突する。
2. (PoC 2 で仮に実装した:`Each` と `rows.map`。末尾の「PoC 2 の結果」)**データの一覧を描く方法**:振る舞いのない行(02 のメモの行)をデータから描く方法がない。テンプレートとキー付きの差分更新を、束縛の仕組みとしてどう書くか。
3. (引数は PoC 2 で `.with(束縛)` を仮に実装した。依存を呼ぶ操作は未決)**操作への引数と、依存を呼ぶ操作**:`onClick={actions.toggle}` は引数を取れない。値の要る操作(`resize(width)`)や行の ID を伴う操作を、マークアップからどう渡すか。また、Toolbar のボタンが `Needs` で受け取った Sidebar の API を呼ぶ場合、`Actions` で書けるのか。
4. **スタンザどうしで共有する状態**:アプリ全体のストアをどこで定義し、どう渡すか。`Needs` / `provide` か、契約のモジュールか。
5. **同じスタンザを置ける回数**:「1 つの親に 1 回」か「1 つのページに 1 回」か。

### B. 段と子の扱い

6. 段の動く順序の正式な規則。`expose` の中身がいつから使えるか。
7. (PoC 2 で仮に実装した:一覧の行にスタンザを置き、`Item()` で項目を受け取る)`attach` に使うテンプレートの書き方(`<Pane.Template />` のような形)。補助の `attachEach` を用意するか。
8. (PoC 2 で実装した。初期状態が true ならテンプレートと中身の両方を書き出し、外すと状態を捨てる)`present` の細部:初期状態が true のときに中身とテンプレートの両方を出すこと。外したときに入力の値などを捨てることの明示。
9. 配置したスタンザに静的な引数を渡すか。
10. 保存をどこで配線するか(`wire` か、保存専用のスタンザか)。

### C. 名前(どれも仮)

11. `connect` か `behavior` か。
12. `write`、`borrow`、`expose`、`Needs`、`provide`、`active`、`present`、`wire`。

### D. 表現

13. ~~CSS の衝突~~ → `@scope` で解決した(下の「CSS のスコープ」)。
14. (テキストは PoC 2 で実装した)`state.bind` で扱える範囲:属性以外(テキスト、`class` の一部、真偽値の属性)。
15. 値の範囲の種類:`bool`、`px`、`oneOf` のほかに何を用意するか。

### E. ビルドと実装

16. Vite で仮想の HTML を入口にできるか。開発サーバーでの配信と HMR(未検証)。
17. プラグインの静的な解析の範囲(条件式の検出、代入の確認、`` css`…` `` の書き下し)。取り除きはやめた。
18. スタンザのテストをどの環境で書くか。
19. ランタイムの検査(ハンドルの持ち主、二重の借用、確定後の登録)をどこまで本番に残すか。

### F. 既存との関係

20. 今の README とサンプルとの関係:スタンザは Poetic の上に作る別の層か、書き方そのものを置き換えるのか。
21. `State` の中身:[reactivity.md](reactivity.md) の `createState`(描画をマイクロタスクで予約する)にするか、シグナルにするか。

---

## PoC の計画

未決事項は、PoC を作って問題になるかどうかで確かめる。PoC では確かめられないことだけを先に決めた。

### 判定の基準

| 観点 | 基準 |
|---|---|
| Poetic の不変条件 | ビルドした HTML に DOM がすべて静的に入っている。クライアントの JS に HTML や CSS の文字列が残っていない。JS が DOM を作るのはテンプレートの複製だけ。表示は状態だけで決まる |
| 振る舞いの一致 | 移植したサンプルが、今のサンプルと同じように動く |
| TS の言語サービス | エディタの上でエラーになる:チャネルに範囲外の型を書く、存在しない ref を参照する、`new State()`、export の名前を変えて参照が切れる。`` css`…` `` の中の `${…}` で補完が効く |
| ランタイムの大きさ | gzip で数 KB 以内 |
| 開発体験 | `html` を書き換えると開発サーバーにすぐ反映される |
| 書き手の誤り | ライブラリと設計ルールだけを渡したサブエージェント(Sonnet、Haiku)が移植しても、規則に反するコードを書かない。書いたなら、型かビルドで止まる |

### 段階と題材

| 段階 | 題材 | 確かめること |
|---|---|---|
| PoC 1 | サンプル 01(サイドバー)+ Page + Toolbar | ビルドの流れ全体、Vite で仮想の HTML を入口にできるか、`Channel` / `write` / `borrow`、`Needs` / `provide`、言語サービス |
| PoC 2 | 02(キー付きの一覧)、04(分割ペイン)、設定ダイアログ | 一覧の描き方、操作への引数、インスタンスごとのチャネル、`attach`、`active` / `present` |

### 置き場所

PoC は `stanza/`(ランタイムとプラグインは `stanza/src/`、移植したサンプルは `stanza/poc/`)に置く。既存の `lib/` と `samples/` には触らず、比べる相手として残す。スタンザが Poetic を置き換えるのか、上に乗る層なのかは、PoC の結果を見てから決める。

### PoC 1 の仮の既定

| 未決事項 | 仮の既定 |
|---|---|
| A1 チャネルを書く範囲 | `:root` |
| A3 操作への引数 | 引数なし。値の要る操作は `connect` から呼ぶ |
| A5 同じスタンザを置ける回数 | 1 つの親に 1 回 |
| C11 `connect` / `behavior` | `connect` |
| F21 `State` の中身 | 描画をマイクロタスクで予約する(`createState` と同じ) |

---

## PoC 1 の結果

ランタイムとプラグインは `stanza/src/`、移植したサンプル 01 は `stanza/poc/01-sidebar/`、書き手向けの規則は [../stanza/RULES.md](../stanza/RULES.md)。`npm run serve` で http://127.0.0.1:4310/stanza/poc/01-sidebar/ を開くか、`npm run stanza:build` で `stanza/dist/` に出力する。

### 判定の基準に照らして

| 観点 | 結果 |
|---|---|
| Poetic の不変条件 | 満たした。ビルドした HTML に DOM がすべて入り、クライアントの JS に HTML と CSS の文字列は残らない(PoC 1 の時点。プラグインが `html(…)` を `void [子のスタンザ]` に、`` css`…` `` を空に置き換えていた。いまは取り除きをやめ、書き下しと標準の tree-shaking で消す。末尾の節) |
| 振る舞いの一致 | 開閉、⌘B、矢印キー、ダブルクリック、リセット、実際のマウスでのドラッグ、再読み込み後の復元を、ブラウザで確かめた。ドラッグ中に ⌘B を押したときに借りた幅が上書きされないことは、操作を再現できず未確認 |
| TS の言語サービス | 用意した 8 種類の誤りがすべて型エラーになった:export 名の誤り、`new State()`、チャネルへの範囲外の型、存在しない ref、引数の要る操作を `onClick` に書く、`style`、CSS 変数のキーに `is()`、要素にないプロパティ。`` css`…` `` の中の補完は未確認(`tsc` では確かめられない) |
| ビルド時の検査 | 束縛を条件式に使う、`Stanza` を最上位の `const` 以外で作る、の 2 つがビルドエラーになった |
| ランタイムの大きさ | クライアントの JS は全体(ランタイム、サンプル、`lib/poetic.ts` の一部)で gzip 5.4 KB |
| 開発体験 | `html` を書き換えると、ページが読み込み直されて反映される(HMR ではなく全体の再読み込み) |
| Vite で仮想の HTML を入口にできるか(E16) | できた。`load` で Page から HTML を返すと、Vite の HTML 処理がそのまま `<script>` と `<link>` を扱う。ビルド時の評価には、プラグインの中で作る一時的な開発サーバー(`ssrLoadModule`)を使った |

### 実装中に見つかったこと

1. **`Refs({ resizer: HTMLDivElement })` はビルド時に落ちる。**定義関数は Node で評価されるので、`HTMLDivElement` が存在しない。タグ名の文字列(`Refs({ resizer: "div" })`)に変えた。型は `HTMLElementTagNameMap` から引ける。
2. **`Needs<T>()` の型は定義関数の外に出ない。**関数の本体の中で決まった型を、TS は戻り値の型に反映できない。定義関数の引数に型注釈 `StanzaTools<{ … }>` を付けて決める形にした。
3. **開発中にモジュールを評価し直すと、同じ ID がもう一度登録される。**ID は構造上一意なので、重複の検査をやめて上書きにした。
4. **子の根の要素は自分自身が `data-stanza` を持つ。**持ち主は「親の要素から `closest`」でたどる必要がある。
5. **操作の名前に ID の前置きは要らない。**イベントの委譲で `closest("[data-stanza]")` をたどれば持ち主が分かるので、`data-on="click:toggle"` で足りる。

### サブエージェントによる移植

ライブラリ、`RULES.md`、移植元のサンプルだけを、隔離した作業場所に置いて渡した(リポジトリは見せていない)。

| | Sonnet | Haiku |
|---|---|---|
| `tsc` / `vite build` | 初回から通った | 初回から通った |
| 規則違反(型の握りつぶし、DOM の構造を作る、`style` を書く、チャネルを JS から読む) | なし | なし |
| ブラウザでの動作(こちらで確認) | 開閉、⌘B、矢印キー、ダブルクリック、リセット、ドラッグ、保存がすべて動いた | 同じくすべて動いた |
| 時間と操作数 | 約 74 秒、8 回 | 約 215 秒、17 回 |

**誤りは起きなかった。**ただし、2 つのモデルが**同じ回避策**を取った箇所と、判断に迷ったと報告した箇所は、どれも規則の穴を指している。

| 穴 | 起きたこと | 対応の候補 |
|---|---|---|
| **他のスタンザの状態を属性に写せない** | トグルボタンの `aria-pressed` を束縛するために、両者とも本文とボタンを状態を持つスタンザに取り込んだ(Sonnet は Sidebar に `<main>` ごと、Haiku は全体を 1 つの `Workspace` に)。こちらの移植では、Toolbar が API を購読して `setAttribute` した。**3 つの実装で 3 つの構造**になった | チャネルを束縛の源にする(`aria-pressed={sidebarChannel.bind("open")}`)。チャネルは契約なので、他のスタンザが読んでも書き手は 1 人のまま |
| **根の要素を 1 つにする規則** | Sonnet は `display: contents` のラッパーを足し、Haiku は grid の構造を変えた | 規則を残すなら、ラッパーの書き方を規則に書く。断片を許すなら、コメントの目印で範囲を表す |
| **`px` は「未設定(既定値に任せる)」を表せない** | Haiku は状態に `null` を持ち、`write` で既定値に置き換えた(既定値が model とチャネルの 2 か所に出た)。Sonnet は常に数値を保存した | `write` が `undefined` を返したら属性や変数を消す(`var()` のフォールバックが効く) |
| **一時的な UI のフラグ(ドラッグ中)** | 3 者とも `resizing: bool` をチャネルに足し、`write` では定数 `false`、ドラッグ中は `borrow` で `true` にした。Sonnet は「純粋な UI のフラグに borrow は少し不自然」と報告 | `write` の対象にならない一時的なキーを、チャネルの形で宣言できるようにする |
| **テキストの出力** | 両者とも DomView で `textContent` を書き、規則に合うか迷った | テキストの束縛を入れるか、`connect` での `textContent` を許すと規則に書く |
| **ブラウザが持つ状態とレイアウトの読み取り** | 両者とも `dialog[open]` と `getBoundingClientRect()` を読み、規則に合うか迷った | 「状態を DOM から読み戻さない」の例外として、ブラウザが持つ状態とレイアウトの読み取りは可、と規則に書く |
| **確定と返却の順序** | Haiku は「状態を確定してから返す。逆だと一瞬古い幅が見える」と自分で判断した | `borrow` の節に順序を書く |
| **復元のタイミング** | Haiku は「最初の描画はビルド時の既定値で、復元はその後」と指摘した。保存した幅が既定値と違うと、一瞬ずれる可能性がある | 保存した状態を、最初の描画の前に復元する仕組み(`<head>` の小さなスクリプトなど) |

### PoC 2 に持ち越すこと

- 上の表の穴。とくに「他のスタンザの状態を属性に写す」は、未決 A3(依存の API を呼ぶ操作)と合わせて、PoC 2 の前に方針を決めたい
- 一覧の描き方(A2)、インスタンスごとのチャネル(A1)、`attach`、`active` / `present`
- ドラッグ中の上書きの確認、`` css`…` `` の補完の確認

---

## CSS のスコープ(`@scope`)

> 問い:CSS のスコープは `@scope` をうまく使いたい。

### ブラウザで確かめたこと(Chrome 156)

| 書き方 | 結果 |
|---|---|
| `@scope (X) to (Y)` の中の `.x` | X の中だけに効き、Y から下には効かない |
| `:scope` | スコープの根そのものに効く。根が自分の下限になることはない |
| スコープの外の祖先を条件にする(`:root[data-f] .x`) | **効かない。**`:scope` も `&` も含まないセレクタには、暗黙に `:where(:scope)` が前に付く |
| 同じ条件に `:scope` か `&` を明示する | 効く |
| スコープ付きの `.x` と、後に書いたスコープなしの `.x` | スコープ付きが勝つ。詳細度が同じなら、出現順より先に「スコープの近さ」で決まり、スコープなしは無限に遠い扱い |
| 下限を `:scope [data-stanza] > *` にする | 親は子の根の要素を指せるが、子の中身には届かない。子の根に親と子が同じ詳細度で指定したら、近い子が勝つ |

### 決めたこと

- プラグインが、スタンザとページの `css` を `@scope ([data-stanza="<ID>"]) to (:scope [data-stanza] > *) { … }` で包む。**子の DOM に触らない**という規則が CSS でも成り立ち、**置き場所は親、中身は子**という分担が CSS の仕組みで保証される。クラス名の衝突(未決 D13)もなくなる。
- `channel.is()` の出力を `:scope:where(:root[…], :root[…] *)` にした。「スコープの根が、条件を満たす `<html>` 自身か、その子孫であること」という意味で、根が `<html>` のページでも、入れ子のスタンザでも一致する。単独で書けば根の要素、子孫セレクタを続ければ中の要素を指す。
- 根の要素は `:scope` で指す。文書全体の見た目(`body` の grid、ドラッグ中のカーソル)はページの `css` に置く。
- 黙って効かないセレクタはビルドエラーにする:スタンザで `html` / `body` / `:root` を主語にしたもの、`:scope` も `&` もなく根の要素のクラスを主語にしたもの(入れ子の CSS は見ない簡易な検査)。

PoC 1 のサンプルは、根をクラスで指していた箇所(`.sidebar`、`.actions`、`.dom-view`)を `:scope` に、Sidebar にあった `body` のカーソルの指定をページに移した。ビルドした CSS は lightningcss を通っても `@scope` のまま残り、ブラウザで開閉、ドラッグ中のカーソル、つまみ、配置が元どおりに効くことを確かめた。

サブエージェントの 2 つの移植は、どちらも根の要素をクラスで指し、Sonnet は `body` もスタンザに書いていた。今の規則なら、どちらもビルドエラーで止まる(書き直しはしていない)。

### 未決

- `@keyframes`、`@font-face`、`@property` を `@scope` の中に置けるか、置いたら大域になるか。プラグインが外に出して名前に接頭辞を付ける必要があるか。
- Firefox の対応した版の確認。
- セレクタに長い ID が入る。本番では短いハッシュにする。
- 検査は入れ子の CSS(`.a { .b { … } }`)を見ていない。

---

## html / css をブラウザで何もしない関数にする

> 問い:変形して html、css を消すのは違う。ランタイムでは何もしない関数にすればよい。TSX のまま(独自の `.stanza` 構文は作らない)で詰める。

### 決めたこと

- プラグインは `html(…)` と `` css`…` `` を取り除かない。ブラウザでは、これらは何もしない関数として呼ばれる。
- 本番の束からは、標準の tree-shaking で消す。Vite の設定に `treeshake.manualPureFunctions: ["html", "css"]` を入れ、「結果を使わない呼び出しは消してよい」とバンドラに伝える。
- **プラグインは、定義関数の中の `` css`a${x}b` `` を `css({ raw: ["a", "b"] }, x)` に書き下す。**タグ付きテンプレートの呼び出しを JS の仕様どおりに書いただけなので、開発でも本番でも意味は変わらない。Rolldown がタグ付きテンプレートを消さない(下の表)ことへの対処で、消すこと自体はバンドラに任せる。
- `` css(`…`) ``(タグなしのテンプレート)にはしない。CSS のエスケープ(`content: "\2014"`)は、タグなしのテンプレートでは構文エラーになる。
- 道具の `css` は `String.raw(strings, …values)` で生の文字列を使う(それまでは解釈後の文字列を使っていて、`"\2014"` が `undefined` になっていた)。
- 補間の式(`sidebarChannel.is(…)` の呼び出し)は束に残る。動作には影響しない。

### 確かめたこと(Rolldown 1.3.4 と 1.4.0 で同じ)

| 書き方 | 本番の JS に残るもの |
|---|---|
| `html(<div ref={refs.a} onClick={actions.x} />)` | JSX は消える(oxc が `/* @__PURE__ */` を付ける)。`refs.a` などのプロパティの読み取りが残る |
| `` css`…` ``(補間なし、または定数だけ) | 消える |
| `` css`… ${ch.is("open", false)} …` `` | **CSS の文字列ごと残る。**補間が定数に畳めないタグ付きテンプレートは消えない。補間がプロパティの読み取り、`@__NO_SIDE_EFFECTS__` の関数、`/* @__PURE__ */` の呼び出しを入れた const でも同じ。`propertyReadSideEffects: false` でも変わらない |
| `` css(`… ${x} …`) ``(普通の呼び出し) | 呼び出しと文字列は消え、`` `${x}` `` が残る(テンプレートは `x` を文字列にするので、`toString` の副作用があり得る) |
| `css({ raw: ["…", "…"] }, ch.is("open", false))`(書き下した形) | 呼び出しと文字列は消え、`ch.is("open", false)` だけが残る |

タグ付きテンプレートは補間を文字列にせずタグに渡すので、補間に副作用がなければ丸ごと消せるはず。タグ付きテンプレートの扱いだけが慎重すぎる。最小の再現:`` export function main(css, x) { css(`call ${x}`); css`tagged ${x}`; } `` を `manualPureFunctions: ["css"]` で束ねると、前者は消え、後者は丸ごと残る。Rolldown への問い合わせはリポジトリの持ち主が行う。

PoC 1 の本番の JS は、書き下す前が 14.25 KB(gzip 5.89 KB)、書き下した後が 13.30 KB(gzip 5.44 KB)。取り除いていたとき(gzip 5.4 KB)とほぼ同じ。開発サーバーとビルドした版の両方で、ブラウザで動作を確かめた。

### 試して戻したもの

- `html(() => <…/>)`、`` css(() => `…`) ``(関数を渡す形):今の Rolldown でも全部消える(gzip 5.44 KB)が、書き方が変わり、`css` のタグを失うので戻した。

---

## PoC 2 の結果(02 キー付きの一覧)

`stanza/poc/02-keyed-list/` に 02 を移植した。04(分割ペイン)と設定ダイアログは後の節。

### 仮に決めて実装したもの

- **一覧(A2)**:`const rows = Each(state, st => items, item => key)` で宣言し、`<ul>{rows.map(row => <li …>…</li>)}</ul>` と書く。
  - ビルドは `<template data-each="0">` に行のマークアップを 1 つ、続けて初期の項目の行(`data-key` 付き)を書く。
  - ブラウザでは描画のたびに項目を作り直し、キーで行を突き合わせる。同じキーの行は同じ要素を使い回し、並びは `moveBefore` で直す(要素の状態を保ったまま動かす。ない環境では `insertBefore`)。新しいキーだけテンプレートを複製し、なくなったキーの行は外す。**JS が DOM を作るのはテンプレートの複製だけ**という不変条件のまま書けた。
  - 行の中は `row.bind.x` で項目に束縛する。`data-bind="data-selected:r0.selected"` のように「r一覧の番号.キー」で書き出し、値は行の要素の `data-key` から項目を引く。
- **テキストの束縛(D14)**:`<span>{row.bind.title}</span>`。束縛を要素のただ 1 つの子に限り、`data-bind="#text:…"` で中身を置き換える。
- **操作への引数(A3 の半分)**:`onClick={actions.select.with(row.bind.id)}`。引数を 1 つ取る操作に、束縛を渡す。`data-on="click:select=r0.id"` と書き出し、値はイベントのときに引く。型は「引数 1 つの操作に、同じ型の束縛」だけを通す。

### 判定の基準に照らして

| 観点 | 結果 |
|---|---|
| Poetic の不変条件 | 満たした。初期の 4 行はビルドした HTML に入り、追加した行はテンプレートの複製。選択・星・名前の変更中は `data-*` と `aria-pressed` に写し、見た目は CSS が決める。空の表示は `.list:has(> li) + .empty` で CSS が決める |
| 振る舞いの一致 | 選択、星、3 種類の並べ替え、追加、F2 / ダブルクリックでの名前の変更(Enter で確定、Escape で取り消し、フォーカスが外れたら確定)、Delete での削除と次の行へのフォーカス、↑↓ での移動、全部消したときの空の表示を、ブラウザで確かめた。**並べ替えても行の要素は同じものが動き、フォーカスが残る**(元のサンプルは丸ごと作り直すので、ID で覚えて戻していた) |
| TS の言語サービス | 引数の要る操作をそのまま `onClick` に書く、型の違う束縛を `.with` に渡す、項目にないキーを `row.bind` で読む、の 3 つが型エラーになった |
| ランタイムの大きさ | ページを 2 つにすると、Vite がランタイムを共通のチャンクに分けた。02 はページのチャンク gzip 2.2 KB + ランタイム gzip 4.3 KB |

### 実装中に見つかったこと

1. **描画の後に動かす手段がない。**新しい行へのフォーカス、名前の変更を始めたときの入力欄の選択は、描画の後でないと要素が見えない。描画はマイクロタスクで予約されるので、操作の後に `queueMicrotask` で並べれば動くが、実装の順序に頼っている。`connect` の道具に「描画の後」(`rendered()` や `afterRender`)を足す候補。
2. **初期値に現在時刻や乱数を使えない。**初期値はビルドとブラウザの両方で評価され、ずれると最初の描画で書き換わる。元のサンプルは起動時に乱数で更新日を決めていたが、固定の時刻にした。同じ理由で、時刻や乱数を使う操作(追加、更新日の変更、名前の確定)は値を引数で受け取り、`connect` が決めて渡す。
3. **一時的な UI を要素の差し替えで作らない。**元のサンプルは名前の変更中にボタンを `<input>` に差し替えていた。移植では各行に入力欄を最初から置き、`data-editing` で CSS が出し分ける。差し替えがないので、作り直しで入力欄が消える落とし穴(元のサンプルの `editing.finish` の順序の工夫)もなくなった。
4. **フォームの値とフォーカスは connect で扱う。**`<select>` の値、入力欄の値の設定と選択、`focusout` は `connect` で書いた。PoC 1 で見つかった「ブラウザが持つ状態は読んでよい」という穴が、ここでも要る。
5. **フォーカスのイベントは、ページにフォーカスがないと起きない。**自動の確認で `blur()` を呼んでも `focusout` が起きず、確定しないように見えた。実際にクリックして確かめると動いた。
6. **PoC 1 の Sidebar で、二重に借りる例外が出ていた。**`pointerup` が届かないまま次の `pointerdown` が来ると、`borrow` が「すでに借りています」で落ちる。`pointerdown` で前のドラッグを確定して返し、`lostpointercapture` でも返すように直した。借りる側が「返し忘れ」に強い形を規則に書くか、`borrow` が前の貸し出しを自動で返すかは未決。
7. **ページを 2 つにすると、ビルドが終わらなくなった。**ビルド時の評価に使う一時的な開発サーバーを `inner ??= await createServer(…)` で作っていたため、2 つのページを同時に読むと 2 つ作られ、片方が閉じられずに残った。作る約束(Promise)を 1 つだけ持つように直した。

## PoC 2 の結果(04 分割ペイン)

`stanza/poc/04-split-panes/` に 04 を移植した。ライブラリには何も足していない(02 で入れた `Each`、`.with`、テキストの束縛だけで書けた)。

### 書き方

- 元のサンプルは、分割の木から入れ子の箱(`.split`)を作り直し、ペインの要素をその中へ付け替えていた。付け替えで失われるフォーカス、選択範囲、スクロール位置を、覚えて戻していた。
- 移植では**箱を作らない**。木から「ペインの矩形」と「境界線の位置」を割合(0〜1)の平らな一覧にし、`Each` で 2 つの層(`.panes`、`.dividers`)に描く。位置は `data-x` / `data-y` / `data-w` / `data-h` に束縛し、CSS が型付きの `attr()` で読む:`--x: attr(data-x type(<number>), 0); left: calc(var(--x) * 100% + 3px)`。
- ペインの要素は、分割しても閉じても**DOM の中で動かない**。変わるのは `data-*` の値だけ。ペイン 1 の入力中の文字と選択範囲(3〜5)は、何もしなくても残った。表示した数で「ペイン要素を作った回数: 3 / 既存のペインを外して付け直した回数: 0」。
- 境界線のドラッグは、ポインタの位置を分割した領域に対する比率にして `setRatio` を呼ぶ。描画はマイクロタスクでまとまるので、元のサンプルの `perFrame` は要らなかった。ドラッグ中の印は状態(`dragging`)から `data-dragging` に写す。

### 判定の基準に照らして

| 観点 | 結果 |
|---|---|
| Poetic の不変条件 | 満たした。最初のペインはビルドした HTML に入り、増えたペインと境界線はテンプレートの複製。位置、操作対象、ドラッグ中はすべて `data-*` から CSS が決める |
| 振る舞いの一致 | 右と下への分割、閉じる(残った側が繰り上がる)、操作対象の切り替え(クリックとフォーカス)、分割後と閉じた後のフォーカスの移動、境界線のドラッグ(実際のマウス)、ダブルクリックでの比率の戻しを、開発サーバーとビルドした版で確かめた。ペインの最小幅(80px)は、比率を 0.1〜0.9 に収めることで代えた |
| ランタイムの大きさ | ページのチャンク gzip 2.3 KB(ランタイムは 02 と共通) |

### 見つかったこと

1. **入れ子の構造を、平らな一覧と CSS の配置に置き換えられた。**「動的な木の構造」を DOM の入れ子で表さず、状態から計算した位置で表す。JS が DOM を作るのはテンプレートの複製だけ、という不変条件と相性がよい。元のサンプルの主題(箱は作り直し、状態を持つ要素は移動する)は、「要素は動かさず、位置だけ変える」に変わった。
2. **要素ごとの連続値を CSS に渡す手段が、型付きの `attr()` しかなかった。**`style` は書けず、チャネルは `:root` にしか書けない(A1)。型付きの `attr()` は Chrome 133 以降のみで、他のブラウザは未確認。代わりの候補は、行や要素に CSS 変数を束縛する書き方(`style` の一部だけを許す)か、インスタンスごとのチャネル(A1)。lightningcss は `attr(… type(<number>), 0)` をそのまま残した。
3. **1 つの要素に置ける一覧は 1 つ。**ペインと境界線を同じ容器に混ぜられず、2 つの層を重ねた。困らなかったが、規則に書いた。
4. **派生した値を束縛できない。**木の説明(`tree = row(ペイン1, ペイン2)`)や回数は、状態のキーでも一覧の項目でもないので、`connect` で `textContent` を書いた。PoC 1 の「テキストの出力」の穴が残る。`Each` と同じ形で、状態から計算した値を宣言する道具(`Derive(state, st => …)` のような形)が候補。
5. **「描画の後」が、ここでも要った。**分割や閉じるの後に、操作対象のペインの入力欄へフォーカスを移す。状態を購読して `queueMicrotask` で並べた。02 の 1 と同じ穴。
6. **入力欄の初期値はテキストの束縛で書ける。**`<textarea>{pane.bind.text}</textarea>` は既定値(`textContent`)を書くだけで、入力された値(`value`)には触らない。描画のたびに上書きされることはない。
7. **`attach` とインスタンスごとのチャネル(A1)は、04 では要らなかった。**ペインは自分の振る舞いを持たない(一覧の行で足りる)。どちらも設定ダイアログで確かめる。

## PoC 2 の結果(設定ダイアログ)

`stanza/poc/settings-dialog/` に、元のサンプルにない題材として設定ダイアログを書いた。`active`、`present`、attach を 1 つのページで確かめる。

### 題材

- `Settings`:`<dialog>` とタブ。配色と文字の大きさを `settings` チャネルに書き、ページの本文が CSS で読む。
- `GeneralPanel`(`active`):タブを開いている間だけ、開いてからの秒数を数える。閉じると `signal` でタイマーが止まる。
- `AppearancePanel`(`active`):配色と文字の大きさを変える。値は親の状態にあり、`Needs` で受け取った API で変える。
- `FontPreview`(`present`):見た目のタブを開いている間だけ DOM ごとある。[first-render-cost.md](first-render-cost.md) の「閉じたダイアログの中の重いプレビュー」に当たる。
- `ShortcutsPanel` と `ShortcutRow`(attach):ショートカットの一覧の各行が `ShortcutRow` のインスタンス。行ごとに「記録中」の状態を持ち、キーを横取りして記録する。

### 仮に決めて実装したもの

- **`Derive(state, st => ({ … }))`**:状態から計算した値を宣言し、`view.bind.x` で束縛する。`active={view.bind.generalActive}` のように条件に使え、テキストにも使える(`FontPreview` の「1 / 3」)。01 と 04 で見つかった「派生した値を束縛できない」穴を埋める。`data-bind` には `d0.x` と書き、描画のたびに計算し直す。
- **`active`**:子の根の要素に `data-stanza-active="d0.generalActive"` を書き出す。親は描画のたびに条件を見て、子の `connect` / `expose` を動かす・止める。止めると `connect` の `signal` が中断され、`expose` の API は `undefined` になる。状態と DOM は残る。`borrow` の貸し出しも、止めたときに返す。
- **`present`**:子の HTML を `<template data-stanza-present="…">` に書き出し、初期状態が true なら続けて中身も書く。true になったらテンプレートを複製して置き、子を動かす。false になったら子を止めて外し、状態を捨てる。
- **attach**:`rows.map(() => <ShortcutRow />)` のように、一覧の行の根にスタンザを置く。行ごとにインスタンスができ、行がなくなると止まる。行のスタンザは `Item<T>()` で項目を受け取り、`item.bind.label` で束縛する(`data-bind` には `i.label`)。ビルドは項目の値で各行を描くので、最初の HTML に 3 行が値つきで入る。

### 確かめたこと

| 観点 | 結果 |
|---|---|
| `active` | 閉じている間は数えず(0 秒)、開いて一般のタブにいる間だけ数えた(2 秒)。見た目のタブに移ると止まり、戻ると「有効になった回数」が 2 になって秒数が 0 から数え直した |
| `present` | 最初の HTML には `<template>` だけがあり、見た目のタブを開くとプレビューが現れた。「別の文にする」で 2 文目にしてからタブを移って戻ると、1 文目に戻った(状態を捨てて作り直した) |
| attach | 3 行がそれぞれ `ShortcutRow` のインスタンスになり、記録中の状態は行ごと(1 行だけが記録中)。記録すると親の項目が変わり、`item.bind.combo` の表示が変わった(Mod+K → Mod+J)。並び替えなしで同じ要素が使い回された |
| チャネル | 配色を暗くすると `<html data-settings-mode="dark">`、文字の大きさを 22 にすると本文とプレビューの両方が 22px になった |
| 実際のキー | 記録中の Esc は記録の取り消しだけで、ダイアログは閉じない。記録していないときの Esc はダイアログを閉じ、状態も閉じた |
| ビルド | 開発サーバーとビルドした版の両方で動いた。01、02、04 もビルドした版で動作を確かめ直した |

### 見つかったこと

1. **行ごとのインスタンスは、チャネルなしで書けた(A1)。**記録中の印は `ShortcutRow` の状態から自分の根の要素の `data-recording` に写し、CSS は `:scope[data-recording="true"]` で読んだ。親や他のスタンザが知りたければ `:has([data-recording="true"])` で読める。インスタンスごとのチャネルが要るのは「他のスタンザの CSS が、特定のインスタンスの連続値を読む」ときだけで、まだその例に出会っていない。
2. **`rows.map(…)` の行のマークアップが、本番の束に残っていた。**`html(…)` の中の `rows.map` はメソッドの呼び出しなので、バンドラは副作用があり得るとみなし、行の JSX と `jsx` の関数を残していた(02 の束に `row-title` が残っていた)。プラグインが `html(…)` の中の呼び出しに `/* @__PURE__ */` を付けるようにした。注釈だけで意味は変わらない。02 のページの束は gzip 2.17 KB から 1.69 KB になった。
3. **同じファイルの中で、後ろで定義したスタンザを置くと落ちる。**`html` は定義のときに評価されるので、`ShortcutsPanel` の中の `<ShortcutRow />` が初期化前の参照になった。置かれる側を先に書く、と規則に書いた。
4. **`Item<T>()` の型は、親の項目と照らし合わせられない。**`Needs` と同じく注釈で決めている。親の `Each` の項目の型と揃っているかは、ビルドでも確かめていない。
5. **`active` は子孫に伝わらない。**`ShortcutsPanel` が止まっていても、その行の `ShortcutRow` は動いている。今回は記録中でなければ何もしないので困らなかったが、止まった親の子孫を止めるかは決めていない。
6. **止まっている子の操作は動く。**`active` が止めるのは `connect` と `expose` だけで、`onClick={actions.x}` は動く。CSS で隠しているので押せないが、隠さずに止めた場合の扱いは決めていない。
7. **タブのパネルを隠すのは親の CSS。**親は子の根の要素を指せる(`dialog:not([data-tab="general"]) > .general-panel`)。`@scope` の下限の設計どおりに動いた。

