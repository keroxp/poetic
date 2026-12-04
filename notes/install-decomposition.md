# 考察：install が責務を負いすぎている。どう分解できるか

> 問い：install が責務を負いすぎている気がする。どう分解できるか。

## 結論

install を **model、state、view、interactions、persistence、install(配線)** の 6 つに分ける。依存の向きは一方向で、形としては Elm の Model–Update–View を、VDOM なしで手で組んだものになる。

ただし、分ける順序は**先に縦(機能ごと)、次に横(層ごと)**。横に切るのは、下の 6 章の基準に当てはまったときだけでよい。

---

## 1. 今の install が抱えている仕事

サンプル 01・05 と Poem の `settings.ts`(650 行)から拾うと、次のとおり。

1. DOM を探す(`$()`)
2. 保存先から読み、検証し、古い形式から移行する
3. 状態を持つ
4. 次の状態を決める(判断)
5. 描画する
6. イベントを受けて、どの操作かに翻訳する
7. 操作中の一時的な状態を持つ(ドラッグ、キーの記録、名前の変更中)
8. 保存先に書く
9. 外部向けの API を返す
10. 後片付け(リスナーを外す)

---

## 2. 分解の案：6 つの部品

| 部品 | 担当する仕事 | 純粋か | 置き場所 |
|---|---|---|---|
| **model** | 状態の型、遷移の純粋関数、`restore`(4、2 の検証と移行) | 純粋 | `sidebar/model.ts` |
| **state** | 現在の値を持ち、変化を購読者に知らせる(3) | 汎用の道具 | `lib` の `createState` |
| **view** | 部品の参照を集める、状態から DOM に書く(1、5) | 冪等 | `sidebar/view.ts` |
| **interactions** | イベントを操作に翻訳する。一時的な状態を持つ(6、7、10) | 命令的 | `sidebar/interactions.ts` |
| **persistence** | 保存先への読み書き、デバウンス(2 の読み込み、8) | 境界 | `main.ts` で配線 |
| **install** | 上の部品をつなぎ、API を返す(9) | 配線だけ | `sidebar/index.ts` |

依存の向きは一方向である。interactions は model の関数を呼び、state に `set` する。view は state を購読する。persistence も state を購読する。install はそれらを組み立てるだけ。

[functional.md](functional.md) の「関数型の核と命令的な殻」でいえば、model が核、view と interactions が殻、install が殻をつなぐ配線になる。

---

## 3. サンプル 01 を分解するとこうなる

```ts
// sidebar/model.ts — 純粋。node --test でそのまま試せる
export interface Layout { readonly open: boolean; readonly width: number | null }
export const initial: Layout = { open: true, width: null };
export const toggle = (s: Layout): Layout => ({ ...s, open: !s.open });
export const resize = (s: Layout, width: number): Layout =>
  ({ ...s, width: Math.min(480, Math.max(160, Math.round(width))) });
export const resetWidth = (s: Layout): Layout => s.width === null ? s : { ...s, width: null };
export function restore(value: unknown): Layout { /* 形を確かめる */ }
```

```ts
// sidebar/view.ts — 参照を集める処理と、冪等な描画
export function queryRefs(root: ParentNode = document) {
  return { toggle: $("[data-toggle-sidebar]", root), resizer: $("[data-resizer]", root), sidebar: $(".sidebar", root) };
}
export function render(html: HTMLElement, refs: Refs, s: Layout) {
  html.dataset.sidebarOpen = String(s.open);
  if (s.width === null) html.style.removeProperty("--sidebar-width");
  else html.style.setProperty("--sidebar-width", s.width + "px");
  refs.toggle.setAttribute("aria-pressed", String(s.open));
}
```

```ts
// sidebar/interactions.ts — イベント → 操作。一時的な状態はここにだけある
export function bind(refs: Refs, state: State<Layout>, html: HTMLElement, signal: AbortSignal) {
  refs.toggle.addEventListener("click", () => state.set(toggle(state.get())), { signal });
  let dragWidth: number | null = null;   // ドラッグ中の幅。状態には入れない
  refs.resizer.addEventListener("pointermove", e => {
    if (!refs.resizer.hasPointerCapture(e.pointerId)) return;
    dragWidth = e.clientX - refs.sidebar.getBoundingClientRect().left;
    html.style.setProperty("--sidebar-width", dragWidth + "px");   // 途中経過の表示(下書きの描画)
  }, { signal });
  refs.resizer.addEventListener("pointerup", () => {
    if (dragWidth !== null) state.set(resize(state.get(), dragWidth));   // 離したときに確定する
    dragWidth = null;
  }, { signal });
  // …
}
```

```ts
// sidebar/index.ts — 配線だけ
export function installSidebar({ initial, html = document.documentElement }: { initial: Layout; html?: HTMLElement }) {
  const refs = queryRefs();
  const state = createState(initial);
  state.subscribe(s => render(html, refs, s));
  const controller = new AbortController();
  bind(refs, state, html, controller.signal);
  render(html, refs, state.get());
  return { state, setOpen: (open: boolean) => state.set({ ...state.get(), open }), detach: () => controller.abort() };
}
```

```ts
// main.ts — 保存はここで配線する
const saved = persisted(localStorage, "poetic-01-sidebar", restore);
const sidebar = installSidebar({ initial: saved.read() });
sidebar.state.subscribe(saved.write);
```

`apply(persist)` の引数、`storage` への依存、`layout` をその場で書き換える処理、`apply()` の呼び忘れが、すべてなくなる。

### 部品ごとのテスト

| 部品 | テスト |
|---|---|
| model | `node --test` で純粋関数を試す(サンプル 05 と同じ) |
| view | happy-dom に `render(state)` して、`data-*` と `aria-*` を確かめる |
| install 全体 | 操作の列を流した DOM と、最終状態から `render` した DOM を比べる([why-frameworks-won.md](why-frameworks-won.md) の「履歴に依存しない」テスト)。view が分かれているので書きやすい |

---

## 4. いちばん扱いにくい部分：操作中の一時的な状態

ドラッグ中の幅、ショートカットの記録中、名前の変更中の入力欄は、model に入れると「保存しない」「履歴に依存しない」という性質が崩れる。かといって view にも入らない。

そこで、**interactions だけが一時的な状態を持つ**と決める。途中経過を画面に見せる必要があるときは、interactions が CSS 変数や属性に直接書いてよい、という例外を明示しておく(上のドラッグ中の `--sidebar-width`)。確定したら `state.set` し、正式な描画で上書きされる。

この例外を 1 か所に閉じ込めておけば、「表示は状態だけで決まる」という不変条件は、**操作中でないとき**には必ず成り立つ。テストもその前提で書ける。

---

## 5. 分け方の順序：先に縦、次に横

Poem の `settings.ts` を見ると、650 行の大部分は層が混ざっていることより、**機能が混ざっている**ことから来ている。テーマ、配色、形、文字、ウィンドウ、ショートカット、校正ルールが、1 つの install に入っている。

1. **まず縦に切る(機能ごと)**:`installThemeSettings`、`installShortcutSettings`、`installProofreadingSettings` などに分け、ダイアログとタブの切り替えだけを持つ install を別に置く。これだけで 1 つあたり 100〜150 行程度になるはず。
2. **次に横に切る(層ごと)**:縦に切った後でも大きいもの、判断のロジックがあるもの、保存や移行があるものだけを、上の 6 部品に分ける。

縦に切るのは、install が「画面の領域ではなく機能で切る単位」であること([install-vs-component.md](install-vs-component.md))をそのまま守ることでもある。

---

## 6. 分けすぎない基準

30 行の install を 5 ファイルに分けると、Poetic の魅力だった「1 つのクロージャを読めば全部分かる」が失われる。横に切るのは、次のどれかに当てはまったときで十分である。

| 当てはまること | 切り出すもの |
|---|---|
| テストしたい判断がある | model |
| 状態を変える入口が 3 つ以上ある | state と view(呼び忘れを防ぐ) |
| 保存や移行がある | persistence を外に出す |
| 一時的な状態がある | interactions |

当てはまらない小さな install は、今の形のままでかまわない。

---

## 未反映

- サンプル 01 をこの分解で書き換える(保存の切り離し([persistence.md](persistence.md))も同時に)。
- `lib/poetic.ts` に `createState` を足す([reactivity.md](reactivity.md))。
- README の原則 2・3 を、この分解に合わせて書き直すかどうか。
