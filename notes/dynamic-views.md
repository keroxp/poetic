# 考察：起動後に追加されるビューはどう配線するか。消えたときの副作用にどう備えるか

> 問い：install が初期化時に HTML の DOM に配線することは分かった。しかし、アプリの都合で起動後に追加されたビューはどう配線されるのか。使われた側では、ビューが消えたことの副作用に弱くなるのではないか。

## 結論

- install は「起動時に 1 回、ずっと生きる」前提で、後から増えたり消えたりするビューについては README は何も決めていない。サンプルが壊れていないのは、消えるビューがたまたま外部と何もつながっていないからである。
- 後から作るビューは **`attach → detach`** の形にし、寿命を **1 つの `AbortSignal`** で表す。
- 作成と破棄は**所有者が状態の差分から**決める。DOM の変化をきっかけにしない。
- 状態を持たない行には**外部とのつながりを持たせない**。参照は**要素ではなく ID** で持つ。

---

## 1. 起動後に追加されるビューの 3 種類

| 種類 | 例 | 外部とのつながり | 消えたときに必要なこと |
|---|---|---|---|
| **行(状態を持たない)** | 02 のメモの行、05 のタブ | 自分の要素にだけリスナーがある | なし。要素と一緒に GC される |
| **状態を持つ部品** | 04 のペイン、エディタ、プレビュー | ストアの購読、グローバルなキー、Observer、タイマー、通信 | **明示的な後片付け** |
| **外から差し込まれる画面** | ルートが変わったときの画面、ダイアログの中身 | 上と同じ | 同上 |

1 つ目は今の書き方で問題ない。危ないのは 2 つ目と 3 つ目である。

---

## 2. 消えたことの副作用

ビューが DOM から外れても、**外部がそのビューを指したまま**だと、次のことが起きる。

- **購読が残る**:ストアの `subscribe` が、消えたビューの関数を呼び続ける。DOM から外れた要素に書き込み続け、メモリも解放されない。
- **グローバルなリスナーが残る**:`window` の `keydown` が、消えたビューの操作を実行し続ける。
- **非同期の処理が後から戻ってくる**:`fetch`、`setTimeout`、`perFrame` の予約が、消えた後に完了して状態や DOM を書き換える。
- **Observer が残る**:`ResizeObserver`、`MutationObserver`、`IntersectionObserver`。
- **要素への参照が宙に浮く**:`active` が消えたペインを指したまま、`editing` が消えた入力欄を握ったまま。
- **操作の途中で消える**:ドラッグ中やポインターの捕捉中、ダブルクリックの途中(02 で部分更新にした理由)。フォーカスが `<body>` に飛ぶ。

どれもエラーにならず、静かに積み重なる。

---

## 3. 対策

### (a) ビューの寿命を 1 つの AbortSignal で表す

後から作るビューは、install ではなく `attach → detach` の形にする([install-vs-component.md](install-vs-component.md) で分けた名前)。外部とのつながりは、すべて同じ `signal` に結び付ける。

```ts
export function attachPane(element: HTMLElement, { activeEditor }: { activeEditor: Store<Editor | undefined> }) {
  const controller = new AbortController();
  const { signal } = controller;

  element.addEventListener("focusin", onFocus, { signal });
  window.addEventListener("keydown", onKey, { signal });            // グローバルでも signal 付き
  signal.addEventListener("abort", activeEditor.subscribe(render));  // 購読の解除
  const observer = new ResizeObserver(onResize);
  observer.observe(element);
  signal.addEventListener("abort", () => observer.disconnect());

  async function load() {
    const response = await fetch(url, { signal });   // 消えたら通信も止まる
    if (signal.aborted) return;                      // await の後は必ず確かめる
    // …
  }
  return { element, detach: () => controller.abort() };
}
```

「何を外せばよいか」を覚えておく必要がなくなる。`abort()` を 1 回呼べば全部外れる。`lib` の `createStore` の `subscribe` に `{ signal }` を受け取れるようにすれば、もう 1 行短くなる。

### (b) 作成と破棄は、所有者が状態の差分から決める

ビューを作った install(所有者)が、破棄にも責任を持つ。そのきっかけは **DOM の変化ではなく、状態の変化**である。

```ts
const views = new Map<string, ReturnType<typeof attachPane>>();   // id → ビュー

function reconcile(ids: readonly string[]) {
  for (const [id, view] of views) {
    if (!ids.includes(id)) { view.detach(); views.delete(id); }   // 状態から消えたものを破棄
  }
  for (const id of ids) {
    if (!views.has(id)) views.set(id, attachPane(createPaneElement(id), deps));
  }
  container.replaceChildren(...ids.map(id => views.get(id)!.element));   // 並べ直す(移動するだけ)
}
```

- 作成と破棄が**同じ関数の中**にあるので、片方だけ書き忘れることがない。
- 状態を描画するのと同じ流れで寿命が決まる。「表示は状態だけで決まる」という不変条件を、**ビューの存在そのもの**にまで広げることになる。
- これは 04 の「ペインは 1 回だけ作って移動する」(原則 7)に、破棄を足したものである。今の 04 の `close()` は、木からペインを外すだけで破棄していない。ペインが自分の要素にしかリスナーを付けていないので問題になっていないが、ストアを購読した瞬間に漏れが始まる。

### (c) 行のような小さなビューは、そもそもつながらせない

- **イベントの委譲**:リスナーは動かない親(一覧の `<ul>`)に 1 つだけ付け、`event.target.closest("[data-id]")` で行を特定する。行は作り直しても消しても、後片付けが要らない。02 のキー操作はすでにこの形である。
- **データは引数で渡す**:行はストアを購読せず、`render` のたびに作り直されることで最新になる。

### (d) 要素ではなく ID で参照する

`active` に要素やペインのオブジェクトを持つのではなく、`activeId` を持ち、使うときに `views.get(activeId)` で引く。見つからなければ何もしない。消えたものを指し続けることがなくなり、[security.md](security.md) で挙げた「DOM から読んだ ID を検証する」とも同じ形になる。

---

## 4. DOM 側の仕組みに頼る場合

ビューが**所有者の知らないところで**消されうるとき(親が `replaceChildren` する、ほかのライブラリが DOM を書き換える)は、Custom Elements の `disconnectedCallback` が、ブラウザが用意している唯一の「消えたとき」のフックである。

ただし、原則 7 の「移動する」と相性が悪い。`replaceChildren` で要素を移動すると、いったん外れて付け直されるので、`disconnectedCallback` → `connectedCallback` が走る。これを破棄と区別できないと、移動のたびに後片付けと再接続が起きる。新しい `Element.moveBefore()` を使えば、要素の状態を保ったまま移動でき、Custom Elements には専用の `connectedMoveCallback` が呼ばれる。ただし、対応しているブラウザを確かめてから使う必要がある。

基本は 3 (b) の「所有者が状態から決める」とし、DOM のフックは所有者がいない場合の手段と位置づける。

---

## まとめ

| 対象 | 方針 |
|---|---|
| 起動時からあるビュー | install(アプリと同じ寿命) |
| 後から増える、状態を持つビュー | `attach → detach`。寿命は 1 つの `AbortSignal` |
| 作成と破棄のきっかけ | 所有者が状態の差分から決める(`reconcile`) |
| 状態を持たない行 | イベントの委譲と引数渡し。つながりを持たせない |
| ビューへの参照 | 要素ではなく ID。使うときに引き、なければ何もしない |
| 所有者がいない場合 | Custom Elements の `disconnectedCallback`(移動との区別に注意) |

関連:[screen-transitions.md](screen-transitions.md)(画面単位の `mount → dispose`)、[install-decomposition.md](install-decomposition.md)(interactions が `signal` を受け取る形)

---

## 未反映

- `lib/poetic.ts` の `createStore` の `subscribe` に `{ signal }` を受け取れるようにする。
- サンプル 04 を `attach → detach` と `reconcile` の形にし、`active` を ID で持つ。
- README に「起動後に追加されるビュー」の節を足すかどうか。落とし穴の表の「リスナーのリーク」を、この考察に合わせて書き直す。
