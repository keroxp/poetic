# 考察:apply と render は同じものか

> 問い:`apply()` と `render()` は同じものか。

## 結論

役割としては同じもので、どちらも「状態から DOM への唯一の出口」である。README も 1 章の表やデータの流れの図で `apply()` / `render()` と並べている。ただし名前の使い分けはどこにも定義されておらず、サンプルごとに意味がぶれている。名前より、**出口が抱えている 3 つの仕事を分ける**ほうが効果がある。

---

## 1. 暗黙の使い分けと、そのぶれ

| 名前 | 使われている場所 | 実際にやっていること |
|---|---|---|
| `apply()` | 01 サイドバー、03 の `installStatsToggle` | **今ある要素に**属性、CSS 変数、`aria-*` を書く。構造は変えない |
| `render()` | 02、04、05、03 の `installStats` | **子要素を作り直す**(`replaceChildren`) |
| `render()` | 03 の `installStatus` | 今ある `<output>` の値を書くだけ。中身は apply と同じ |

「apply は意味を書く、render は構造を作り直す」という区別がなんとなくあるが、03 の `installStatus` ですでに崩れている。

---

## 2. 出口が抱えている 3 つの仕事

1. **状態を確定する**:サンプル 05 の `update(next)`。同じ値なら何もしない、置き換える、保存する
2. **今ある要素に意味を書く**:`data-*`、CSS 変数、`aria-*`
3. **構造を作り直す**:`replaceChildren`、フォーカスの復元

さらに、サンプル 01 の `apply(persist = true)` は**保存まで**している([samples/01-sidebar/main.js](../samples/01-sidebar/main.js) の `saved.write(layout)`)。ドラッグ中は `apply(false)` と呼び分けており、呼ぶ側が「今は保存すべきか」を覚えていなければならない。これは `apply()` の呼び忘れと同じ種類の、静かなバグの種である。

---

## 3. 整理の案

[reactivity.md](reactivity.md) の `createState` と組み合わせると、次の形にまとまる。

```js
const state = createState(initial);
state.subscribe(render);                    // 出口は 1 つ、名前は render
state.subscribe(debounce(save, 500));       // 保存は DOM と関係ないので別の購読者にする

function render(s) {
  // ② 意味を書く(毎回、全部書く。軽いので差分は取らない)
  root.dataset.sidebarOpen = String(s.open);
  button.setAttribute("aria-pressed", String(s.open));
  // ③ 構造は、変わったときだけ作り直す
  if (s.items !== shownItems) { shownItems = s.items; rebuildList(s.items); }
}
```

- **名前は `render` に揃える**:React、Backbone、lit など、ほかの仕組みと同じ語彙になり、初めて読む人が迷わない。
- **意味を書く処理と、構造を作り直す処理は、`render` の中の 2 種類の処理として扱う**。名前で分けると、03 のようにまたぶれる。
- **保存は `render` から外す**。「ドラッグ中は保存しない」は、`commit` のような明示的な操作か、保存する側のデバウンスで表す。DOM の出口が保存のタイミングを知る必要はない。

README では、原則 3 の「出口は `apply()` の 1 か所」とチェックリストの「`apply()` / `render()` / `update()`」が、この整理に合わせて書き換える対象になる(未反映)。
