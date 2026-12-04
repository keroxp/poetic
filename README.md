# Poetic パターン

フレームワークを使わずに、ブラウザの UI を組み立てるための設計パターン。

「Poetic」は仮の名前で、Poem(日本語テキストエディタ)の Web 版 UI で使われている書き方を整理したものです。新しい発明ではなく、昔からある手法(Module パターン、render 関数、状態クラス、Observer)の組み合わせです。それらを**一貫した約束事**としてまとめ直しています。

> **一言で言うと**
> 状態はクロージャに、DOM はその写しに、見た目は CSS に。
> JS は DOM に「意味」(`data-*` 属性、CSS 変数、`aria-*`)だけを書き、どう見せるかはブラウザに任せる。

---

## 目次

1. [構成要素と既存の名前](#1-構成要素と既存の名前)
2. [10 の原則](#2-10-の原則)
3. [データの流れ](#3-データの流れ)
4. [状態の 4 分類](#4-状態の-4-分類)
5. [モジュール間の伝達](#5-モジュール間の伝達)
6. [リストとツリー：作り直し方式が成り立つ条件](#6-リストとツリー作り直し方式が成り立つ条件)
7. [落とし穴と対策](#7-落とし穴と対策)
8. [テスト戦略](#8-テスト戦略)
9. [React などとの比較と向き不向き](#9-react-などとの比較と向き不向き)
10. [チェックリスト](#10-チェックリスト)
11. [サンプル](#11-サンプル)

---

## 1. 構成要素と既存の名前

| 部品 | 既存の名前 | Poetic での姿 |
|---|---|---|
| 状態をクロージャに閉じ込め、操作用の API だけを返す | Module パターン / Revealing Module パターン | `installXxx()` が `{ open, close, ... }` を返す |
| 状態を変えたら、1 つの関数で DOM に反映し直す | render 関数(Backbone の `View#render()`)、単方向データフロー | `apply()` / `render()` |
| リストを毎回作り直す | 全体を再描画する方式 | `list.replaceChildren(...items.map(row))` |
| 状態を属性で表し、見た目を CSS で切り替える | 状態クラス(SMACSS の State ルール `.is-open`)、`data-state`(Radix UI など) | `data-sidebar-open="false"` |
| JS から CSS へ値を渡す | CSS カスタムプロパティを API として使う | `--sidebar-width: 300px` |
| 構造は HTML に書き、JS は後から振る舞いを付ける | Unobtrusive JavaScript、プログレッシブエンハンスメント | 静的な骨組みを `$()` で取得する |
| モジュール間で値を共有して通知する | Observer / Pub-Sub(Svelte のストア、nanostores) | `createStore()` と `subscribe()` |
| ブラウザが管理する状態は複製しない | DOM を真実の源にする | `dialog[open]`、`:hover`、`hasPointerCapture()` |

---

## 2. 10 の原則

### 原則 1：静的な構造は HTML に書き、JS はそれを取得する

骨組み(サイドバー、ツールバー、ダイアログ)は HTML に最初から書いておきます。JS は `$()` で取得し、振る舞いを付けるだけです。

```js
// 見つからなければ例外にする。HTML を変えたときのずれを、実行時にすぐ見つけるため。
export function $(selector, root = document) {
  const element = root.querySelector(selector);
  if (!element) throw new Error(`要素が見つかりません: ${selector}`);
  return element;
}
```

### 原則 2：状態は install 関数のクロージャに置き、API だけを返す

```js
export function installSidebar({ root = document.documentElement, storage = localStorage } = {}) {
  const layout = read(storage);            // 状態。外からは見えない
  // ...
  return { isOpen, setOpen, reset };       // 外部向けの API
}
```

- クラス階層は作りません。1 つの機能を 1 つの関数にまとめます。
- **依存(`root`、`storage`、外部 API)は引数で受け取ります。** グローバルを直接参照すると、テストで差し替えられなくなります。

### 原則 3：状態から DOM への出口は 1 つにし、書き換えたら必ず呼ぶ

```js
const toggle = () => { layout.open = !isOpen(); apply(); };   // 書き換えたら apply()
```

変更を自動で検知する仕組みはありません。代わりに「**入口はいくつあってもよいが、出口は `apply()` の 1 か所**」という約束で、整合性を保ちます。クリック、キー、メニュー、外部 API のどこから来ても、同じ `apply()` を通ります。

状態を 1 つの値にまとめられるなら、`update(next)` に約束を閉じ込めるとさらに安全です(サンプル 05)。

```js
function update(next) {
  if (next === state) return;   // 純粋関数が同じ値を返したら、何もしない
  state = next;
  save(state);
  render();
}
```

### 原則 4：DOM には「意味」だけを書き、見た目は CSS が導き出す

```js
function apply() {
  root.dataset.sidebarOpen = String(isOpen());                    // 意味：開いているか
  root.style.setProperty("--sidebar-width", layout.width + "px"); // 値：幅
  button.setAttribute("aria-pressed", String(isOpen()));          // アクセシビリティ
}
```

```css
:root { --sidebar-width: 240px; }                                  /* 既定値 */
body  { --left-size: var(--sidebar-width); grid-template-columns: var(--left-size) 1fr; }
[data-sidebar-open="false"] body     { --left-size: 0px; }
[data-sidebar-open="false"] .sidebar { display: none; }
```

- JS は `style.display` や `style.width` を直接いじりません。
- `<html>` に書いた 1 つの属性が、子孫セレクタを通じてページ中の要素へ伝わります。**CSS のカスケードが、依存関係の伝播を担います。**
- 値を消せば(`removeProperty`)、CSS の既定値に戻ります。既定値は CSS 側の 1 か所で管理します。

### 原則 5：状態は ID をキーに持ち、DOM は使い捨ての写しにする

```js
const notes = new Map();      // id → データ(正)
const starred = new Set();    // id で持つ UI 状態(正)
const rows = new Map();       // id → 行の要素(作り直すたびに張り直す索引。正ではない)
```

DOM 要素に状態を持たせないので、丸ごと作り直しても何も失われません。React の `key` が担っていた同一性を、**DOM ではなくデータの ID で**管理します。

### 原則 6：作り直すときは、フォーカスと一時的な状態を ID で引き継ぐ

```js
function render() {
  editing?.finish(true);                                    // 入力中の欄は先に確定する
  const focusedId = list.contains(document.activeElement)
    ? document.activeElement.closest("[data-id]")?.dataset.id : undefined;
  rows.clear();
  list.replaceChildren(...ordered().map(row));
  if (focusedId) rows.get(focusedId)?.focus();             // 同じ ID の新しい要素に戻す
}
```

### 原則 7：状態を持つ重い要素は、作り直さずに移動する

エディタ、`<textarea>`、`<video>` のように内部状態(入力内容、カーソル、スクロール位置、再生位置)を持つ要素は一度だけ作り、要素を使い回します。作り直すのは、それを包む箱だけです(手動の `key`)。

```js
function build(node) {
  if ("pane" in node) return node.pane.element;   // 既存の要素を返す(移動するだけ)
  const box = document.createElement("div");      // 箱は毎回新しく作る
  box.append(build(node.children[0]), divider, build(node.children[1]));
  return box;
}
root.replaceChildren(build(tree));
```

### 原則 8：モジュール間は共有ストアでつなぎ、直接呼び合わない

```js
export function createStore(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    get: () => value,
    set(next) { if (Object.is(next, value)) return; value = next; for (const l of listeners) l(value); },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}
```

`<html>` の `data-*` 属性は、`MutationObserver` で JS からも観測できます。CSS 向けの出力が、そのまま JS 向けの通知経路にもなります(原則 4 との両立)。

```js
new MutationObserver(render).observe(root, { attributes: true, attributeFilter: ["data-stats-open"] });
```

### 原則 9：ブラウザが管理する状態は複製せず、DOM から読む

```js
if (document.querySelector("dialog[open]")) return;    // ダイアログが開いているか
if (!resizer.hasPointerCapture(event.pointerId)) return; // ドラッグ中か
if (button.matches(":hover")) update();                // ホバーしているか
```

JS 側に同じ値を複製すると、ずれが生じる危険のほうが大きくなります。真実の源は次のように分担します。

- **クロージャが正**：アプリの状態。DOM はその写しで、書き込むだけで読み戻さない。
- **DOM が正**：ブラウザが管理する状態(ダイアログの開閉、ホバー、ポインターの捕捉、フォーカス)。

### 原則 10：判断のロジックは純粋関数に切り出す

install 関数の中で判断を書くと、テストできません。「次の状態を決める」部分は、DOM に触れない純粋関数にします。

```js
// tabs-model.ts：DOM も localStorage も知らない
export function close(state, id) {
  const index = state.tabs.indexOf(id);
  if (index < 0) return state;
  const tabs = state.tabs.filter(tab => tab !== id);
  const active = state.active === id ? tabs[index] ?? tabs[index - 1] ?? null : state.active;
  return { tabs, active, preview: state.preview === id ? null : state.preview };
}

// main.ts：入力を関数に渡し、結果を描画するだけ
close.addEventListener("click", () => update(model.close(state, id)));
```

---

## 3. データの流れ

```
                ┌───────────────────── install 関数(クロージャ) ─────────────────────┐
                │                                                                      │
 クリック ──────┤                                                                      │
 キー入力 ──────┼──▶ 状態を書き換える ──▶ apply() / render() ──┬──▶ <html data-*>       │
 IPC・メニュー ─┤     (判断は純粋関数)                          ├──▶ CSS 変数           │
 外部 API ──────┤                                               ├──▶ aria-*             │
 ストアの通知 ──┘                                               ├──▶ 子要素の作り直し    │
                │                                               └──▶ 保存(確定時だけ)   │
                └──────────────────────────────────────────────────────────────────────┘
                                                  │
                         ┌────────────────────────┼─────────────────────────┐
                         ▼                        ▼                         ▼
                CSS のカスケードで        MutationObserver で         レイアウトの変化
                関係する要素へ伝わる       他の JS モジュールへ伝わる    (ブラウザが再計算)
```

流れは**一方向**です。DOM を読み戻して状態を作ることはしません。例外は原則 9 の「ブラウザが管理する状態」だけです。

---

## 4. 状態の 4 分類

| 種類 | 置き場所 | 誰が使うか | 例 |
|---|---|---|---|
| ① 見た目だけの状態 | クロージャ → `data-*` / CSS 変数 | CSS | 開閉、幅、テーマの色、選択中の印 |
| ② ロジックが判断に使う状態 | クロージャの変数 | イベントハンドラ、非同期処理 | タブの構成、文書の一覧、保存待ちのキュー、ドラッグ中の対象 |
| ③ モジュール間で共有する状態 | 共有ストア(`subscribe` 付き) | 複数のモジュール | 操作対象のエディタ、キー割り当て、設定 |
| ④ 専用の仕組みが持つ状態 | そのライブラリの状態モデル | ライブラリ自身 | エディタ本文(CodeMirror の `EditorState` など) |

CSS 変数に任せるのは①だけです。②は画面に出さない状態で、むしろこちらのほうが多くなります。

```js
// ② の例：保存のデバウンスと直列化。画面とは関係ない
const pending = new Map();
let timer;
let saving = Promise.resolve();
function schedule(id, data) {
  pending.set(id, data);
  clearTimeout(timer);
  timer = setTimeout(() => { saving = saving.then(() => writeAll(pending)); }, 500);
}
```

---

## 5. モジュール間の伝達

`apply()` は**他のモジュールの関数を呼びません**。React のような親子のツリーはなく、install 関数は `main.ts` の中で横並びに呼ばれるだけです。伝達の経路は次の 4 つです。

| 経路 | 向き | 仕組み |
|---|---|---|
| CSS のカスケード | 状態 → 子孫要素の見た目 | `<html>` の `data-*` 属性と CSS 変数 |
| 共有ストア | モジュール ⇄ モジュール | `subscribe()` |
| 属性の観測 | 状態 → 他のモジュールの JS | `MutationObserver` |
| 返した API | 他のモジュール → このモジュール | `installTools(sidebarApi)` のように引数で渡す |

```js
// main.ts は配線するだけ。各 install は互いを import しない
const sidebar = installSidebar();
installTools({ panels: sidebar });   // ツールパネルはサイドバーを操作できる
installStats();                       // 統計パネルは data-* 属性を観測するだけ
```

依存の向きは常に明示します。「A が B を操作する」なら、B の API を A に引数で渡します。「A の変化を B が知りたい」なら、ストアか属性の観測を使います。

---

## 6. リストとツリー：作り直し方式が成り立つ条件

React が苦手としていた問題(並べ替え・挿入・削除での同一性の取り違えと、状態の消失)は、どちらも「**状態が DOM 要素やコンポーネントのインスタンスに紐づいている**」ことが原因でした。Poetic では次の 4 つの条件で、問題そのものを避けます。

1. **作り直す要素は状態を持たない**(原則 5)。ボタンとラベルだけにし、状態は ID をキーにクロージャへ置く。
2. **状態を持つ要素は作り直さずに移動する**(原則 7)。
3. **件数が小さい**。数十〜数百件なら、丸ごと作り直しても体感できる遅さにはならない。
4. **巨大なリストは専用の仕組みに任せる**。10 万行の本文のようなものは、表示範囲だけを描画するライブラリ(仮想スクロール、CodeMirror など)の担当にする。

さらに、重くなる箇所だけを個別に最適化します。

```js
// 結果が前回と同じなら DOM を作り直さない
const key = items.map(item => item.text).join("\n");
if (key === shownKey) return;
shownKey = key;
list.replaceChildren(...items.map(row));

// 1 項目だけ変わったときは、作り直さずに書き換える
rows.get(id).querySelector(".title").textContent = title;
```

---

## 7. 落とし穴と対策

| 落とし穴 | 症状 | 対策 |
|---|---|---|
| **`apply()` の呼び忘れ** | 状態は変わったのに、画面が古いまま。エラーは出ない | 状態の変更を `update(next)` の 1 か所に集める(原則 3)。テストで「操作後の `data-*` 属性」を確かめる |
| **`apply()` 内の更新漏れ** | `data-*` は変わったのに `aria-pressed` が古い | 関係する属性を `apply()` の中でまとめて書く。`aria-*` も同じ出口で書く |
| **作り直しでフォーカスが消える** | キーボード操作の途中で、フォーカスが `<body>` に飛ぶ | ID で覚えて戻す(原則 6) |
| **作り直しで一時的な状態が消える** | 名前の変更中の入力欄、ホバー、一覧のスクロール位置が失われる | 作り直す前に確定する。または作り直さずに差し替える。スクロール位置は控えて戻す |
| **操作中の要素が消える** | クリックで作り直すと、続く `dblclick` やドラッグの対象が消える(ブラウザによって挙動が異なる) | 選択のような軽い変化は、属性を書き換える部分更新にする。何も変わらない操作では同じ値を返し、作り直しを起こさない |
| **リスナーのリーク** | 購読先を切り替えるたびにリスナーが増える | `AbortController` の `signal` でまとめて外す。`subscribe()` は解除用の関数を返す |
| **スクロール領域の端のつまみが反応しない** | `overflow: auto` の要素の端に置いたリサイズ用のつまみを、スクロールバーの当たり判定が奪う | つまみをスクロール領域の外に置く(サンプル 01) |
| **件数に比例して重くなる** | 1 件の変更で全件を作り直す | 件数が増えたら、ID をキーにした差分更新の関数を 1 つ用意する |
| **真実の源の分散** | クロージャと DOM の両方に同じ情報があり、ずれる | 原則 9 の分担を守る。ブラウザが管理する状態は複製しない |
| **IME** | 変換中の Enter でショートカットや確定が走る | キー処理の冒頭で `if (event.isComposing) return;` |
| **localStorage の扱い** | オリジンが変わると設定が「消える」。壊れた JSON で例外が出る | 読み書きを `try/catch` で包み、既定値に戻す。失うと困るデータはファイルなど別の保存先に置く |

---

## 8. テスト戦略

クロージャに閉じた状態は外から覗けません。そこで、テストしやすい部分を外へ切り出してから、段階的にテストを足します。

| 段階 | 対象 | 道具 | 費用対効果 |
|---|---|---|---|
| 1 | 判断の純粋関数(タブの状態遷移、ドロップ位置、復元処理) | `node --test` | **最も高い**。追加の道具が要らない |
| 2 | DOM 部品(`apply()` の後の `data-*` / `aria-*`、リストの描画) | happy-dom などの軽い DOM | 高い。install 関数が `root` と `storage` を引数で受け取っていることが前提 |
| 3 | 本物のブラウザでの操作(ドラッグ、ダブルクリック、フォーカス、IME) | Playwright | 中程度。`aria-label` と `role` が付いていれば `getByRole` で要素を指定できる |
| 4 | 見た目の回帰(テーマ、レイアウトの崩れ) | スクリーンショットの比較 | 用途を絞れば有効 |

テストしやすくするための書き方は 3 つです。

- install 関数は `root`、`storage`、外部 API を**引数で**受け取る。
- 判断は**純粋関数**にし、何も変わらないときは**同じ値**を返す。
- 起動処理(`installXxx()` の呼び出し)は `main.ts` に集め、**import しただけでは何も起きない**ようにする。

サンプル 05 の [`tabs-model.test.ts`](samples/05-tabs/tabs-model.test.ts) が段階 1 の例です。

---

## 9. React などとの比較と向き不向き

### Poetic の利点

- **命令的なライブラリと相性がよい。** CodeMirror や地図、Canvas のように自前の状態モデルを持つライブラリを、二重管理せずに組み込める。
- **IME とフォーカスに強い。** フレームワークが知らないところで再描画しないので、変換中の入力やカーソルを乱さない。
- **軽い。** ランタイムも依存もない。
- **ブラウザ標準をそのまま使える。** `<dialog>`、Pointer Events、Drag and Drop、`AbortController` を抽象化なしで扱える。
- **JS と CSS の境界が「属性と変数」だけ。** CSS を変えても JS は影響を受けない。

### Poetic の難点

- 状態と DOM の同期を手で書くので、**漏れが静かなバグになる**。
- 作り直し方式では、フォーカスや一時的な状態の引き継ぎを**毎回考える**必要がある。
- install 関数が**大きくなりやすい**(状態・DOM・イベントが 1 つのクロージャに集まるため)。
- コンポーネントライブラリや DevTools など、**エコシステムの恩恵がない**。

### 向き不向きを分ける 2 つの軸

Poetic も宣言的な書き方をしています(`data-*` から CSS が見た目を導く、状態からリストを毎回作り直す)。向き不向きを分けるのは「宣言的かどうか」ではなく、次の 2 つです。

- **構造がデータで変わるか**:状態で変わるのが見た目だけなら CSS で済む。項目の有無や入れ子がデータで変わるなら、その同期を手で書くことになる。
- **振る舞いが中心か、データの表示が中心か**:ドラッグ、編集、IME、再生のような過程は「イベントが来たら、こう変える」と書くのが自然で、状態はウィジェットやブラウザの中にある。

|  | 構造が固定(状態で変わるのは見た目だけ) | 構造がデータで変わる |
|---|---|---|
| **振る舞いが中心** | エディタの周辺、分割ペイン、リサイズ → **最も得意** | ドラッグできるカンバン、ツリーの編集 → 書けるが差分更新が要る |
| **データの表示が中心** | 設定のトグル、テーマの切り替え → CSS だけで十分 | 条件付きの項目があるフォーム、入れ子の入力 → **フレームワークが得意** |

### 向いている場面

- エディタ、地図、描画ツールなど、**中心に命令的なライブラリがある**アプリの周辺 UI
- ドラッグ、編集、ジェスチャーのように、**振る舞いが中心**の UI
- **構造は固定**で、状態によって変わるのは主にレイアウトや表示の切り替えであり、**CSS で表現できる**もの
- 依存を増やしたくない、長く保守する、**小〜中規模**のアプリ
- Electron などで、**起動の速さ**とバンドルの小ささが効くもの

### 向いていない場面

- フォームや詳細画面が大量にあり、**データによって構造が変わる UI**(条件付きの項目、入れ子の入力)の量が多い業務アプリ。分岐の数に比例して、手で書く同期の処理が増える
- 多人数で開発し、**書き方の統一や新しい人の慣れ**が重要なチーム
- 数千件以上のリストを**頻繁に並べ替える**画面(差分更新を自前で書くことになる)

途中で限界が来た場合、Solid や Preact + Signals を**周辺 UI だけに段階的に**入れるのが、Poetic から最も移行しやすい道です。どちらもコンポーネントのセットアップ関数が 1 回だけ実行されるので、install 関数の考え方をそのまま持ち込めます。

---

## 10. チェックリスト

新しい UI 部品を書くとき、またはレビューするときに確認する項目です。

- [ ] 静的な構造は HTML にあり、JS は `$()` で取得しているか
- [ ] 状態は install 関数のクロージャにあり、外へは API だけを返しているか
- [ ] `root`・`storage`・外部 API を引数で受け取っているか
- [ ] 状態を変える箇所はすべて `apply()` / `render()` / `update()` を通っているか
- [ ] JS が `style.display` や幅を直接書かず、`data-*` 属性と CSS 変数だけを書いているか
- [ ] `aria-*` も同じ出口で更新しているか
- [ ] リストの状態は ID をキーに持ち、DOM には持たせていないか
- [ ] 作り直すとき、フォーカスと入力中の状態を引き継いでいるか
- [ ] 状態を持つ重い要素を作り直していないか(移動しているか)
- [ ] 他のモジュールを直接呼ばず、API の受け渡し・ストア・属性の観測でつないでいるか
- [ ] ブラウザが管理する状態(ダイアログ、ホバー、ポインター)を複製していないか
- [ ] 高頻度の更新は `requestAnimationFrame` でまとめ、保存は確定時だけにしているか
- [ ] キー処理で `event.isComposing` を見ているか
- [ ] 判断のロジックを純粋関数に切り出し、テストを書いたか

---

## 11. サンプル

### 実行方法

サンプルは TypeScript で書いています。ブラウザは `.ts` を直接読めないので、開発サーバー(Vite)で変換しながら配信します。最初に依存を入れます。

```bash
npm install
```

```bash
npm run serve
```

<http://127.0.0.1:4310/> を開くと、サンプルの一覧が表示されます。

型チェック:

```bash
npm run typecheck
```

テスト(サンプル 05 の純粋関数)。Node.js が型注釈を取り除いて `.ts` をそのまま実行するので、ビルドは要りません(型注釈の除去が既定で有効な Node.js が必要です。Node.js 26 で確認しています):

```bash
npm test
```

この文書の中のコード片は、読みやすさのため型注釈を省いて JavaScript で書いています。型を付けた形はサンプルを見てください。

### 一覧

| サンプル | 学べること | 試すこと |
|---|---|---|
| [01 サイドバー](samples/01-sidebar/) | 原則 2〜4、9。状態 → `apply()` → `data-*` と CSS 変数。ドラッグは 1 フレームに 1 回反映し、保存は確定時 | 開閉(⌘B / Ctrl+B)、境界のドラッグ、ダブルクリックで幅を元に戻す、再読み込みで復元 |
| [02 ID で持つリスト](samples/02-keyed-list/) | 原則 5、6。丸ごと作り直しても、選択・星・フォーカスを ID で引き継ぐ。軽い変化だけ部分更新する | 並べ替え、追加、Delete で削除、ダブルクリックか F2 で名前の変更、↑↓ で移動 |
| [03 共有ストアと属性の観測](samples/03-store/) | 原則 8。モジュールは互いを知らず、`subscribe` と `MutationObserver` でつながる。閉じたパネルは計算しない | エディタを切り替える、入力する、頻出語パネルを開閉する |
| [04 分割ペイン](samples/04-split-panes/) | 原則 7。箱は作り直し、状態を持つ要素は移動する(手動の `key`) | 入力してから分割・閉じる。「ペイン要素を作った回数」が増えないことを確認する |
| [05 タブ](samples/05-tabs/) | 原則 3、10。判断は純粋関数に切り出してテストし、UI は `update()` → `render()` だけ | プレビュー(クリック)と固定(ダブルクリック)、ドラッグで並べ替え、Alt+1〜9、再読み込みで復元 |

各サンプルの下部には、いま `<html>` に書かれている属性や分割の木が表示されます。操作に応じて DOM に何が書かれるかを観察できます。

### ディレクトリ構成

```
poetic/
├── README.md               この文書
├── index.html              サンプルの一覧
├── package.json            npm test / npm run serve / npm run typecheck
├── tsconfig.json           型チェックの設定(出力はしない。変換は Vite と Node.js が行う)
├── lib/
│   └── poetic.ts           $、createStore、perFrame、persisted などの小さな道具
└── samples/
    ├── shared.css          サンプル共通の見た目
    ├── 01-sidebar/
    ├── 02-keyed-list/
    ├── 03-store/
    ├── 04-split-panes/
    └── 05-tabs/
        ├── tabs-model.ts       純粋関数(状態遷移)
        ├── tabs-model.test.ts  node --test で実行するテスト
        └── main.ts             UI(update → render だけ)
```

各サンプルのディレクトリには、`index.html`(静的な骨組み)と `main.ts`(install 関数と配線)があります。

`lib/poetic.ts` は便利な関数を集めただけで、パターンに必須ではありません。各関数は数行なので、自分のプロジェクトにコピーして使ってかまいません。
