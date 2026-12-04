# 考察：apply() は必ず呼び忘れる。なぜ分離されているのか。リアクティブにしない理由は

> 問い:`apply()` は絶対に呼び忘れる。そもそもなぜ、状態の変更と描画がこのように分離されているのか。リアクティブな仕組みを導入しない理由は何か。

## 結論

守りたいのは「**いつ**描画するかの制御」であって、「**描画するかどうか**を人間が覚えておくこと」まで背負う必要はない。リアクティブにしても描画のタイミングは制御できる。**状態を `set` でしか変えられず、描画が自動で予約される形(段階 1)を Poetic の標準にする**のがよい。

---

## 1. 現状

サンプルには `layout.open = …; apply();` のような組が 10 か所以上ある([samples/01-sidebar/main.ts](../samples/01-sidebar/main.ts) など)。README の落とし穴の表の 1 行目が「`apply()` の呼び忘れ」であること自体が、約束では防げていない証拠である。

---

## 2. なぜ分離されているのか

### 正当な理由：DOM をいつ変えるかを制御したい

Poetic の利点の多くは、ここから来ている。

- 入力中の欄を先に確定してから作り直す(サンプル 02 の `editing?.finish(true)`)
- フォーカスを控えてから戻す
- ドラッグ中は `perFrame` で 1 フレームに 1 回にまとめる
- 保存は確定したときだけにする
- IME の変換中やダブルクリックの途中では作り直さない

「フレームワークが知らないところで再描画しない」ことが、IME とフォーカスに強い理由だった。

### 正当でない理由：状態を直接書き換えているから、変化を検知できない

`layout.open = …`、`delete layout.width`、`starred.add(id)` のように、オブジェクトや Map、Set をその場で書き換えている。これでは Proxy でも使わない限り、変化を検知できない。手で `apply()` を呼ぶのは、この書き方の結果にすぎない。もう 1 つ、「仕組みを持たず、魔法を使わない」という好みもある。

---

## 3. リアクティブを入れる 3 つの段階

### 段階 1：install ごとに状態を 1 つの値にし、描画を自動で予約する(おすすめ)

サンプル 05 の `update(next)` を、もう一歩進めた形。

```js
// lib/poetic.ts に足す案
export function createState(initial, render) {
  let state = initial;
  let scheduled = false;
  const flush = () => { scheduled = false; render(state); };
  return {
    get: () => state,
    set(next) {
      if (Object.is(next, state)) return;
      state = next;
      if (!scheduled) { scheduled = true; queueMicrotask(flush); }   // 何度 set しても描画は 1 回
    },
    flush() { if (scheduled) flush(); },   // 直後に DOM が必要なとき(focus() など)
  };
}
```

```js
// サンプル 01 はこう変わる
const layout = createState(read(storage), apply);
const toggle = () => layout.set({ ...layout.get(), open: !isOpen() });
```

- **呼び忘れが起きなくなる**:状態を変える手段が `set` しかないので、描画も必ず予約される。忘れられるのは「状態を変えること」自体で、それなら画面にすぐ出るバグになる。
- **Poetic の性質はそのまま残る**:出口は `render()` の 1 か所で、CSS による導出も変わらない。タイミングは予約の仕組みが握っているので、`queueMicrotask` を `requestAnimationFrame` に替えれば `perFrame` も兼ねられる。
- **再入の問題も片付く**:サンプル 02 の「render() から再び呼ばれないよう、先に外す」のような手当てが不要になる。
- **代わりに必要になること**:状態をその場で書き換えないこと(開発中は `Object.freeze` で見張る)。テストで描画を待つこと(`await` か `flush()`)。

すでにある `createStore` に `subscribe(render)` すれば、ほとんど同じものになる。足りないのは、何度 set しても描画を 1 回にまとめる仕組みだけである。

### 段階 2：Signals で、属性ごとに細かく更新する

```js
const open = signal(true);
const width = signal(240);
effect(() => { root.dataset.sidebarOpen = String(open.value); });
effect(() => { root.style.setProperty("--sidebar-width", width.value + "px"); });
effect(() => { button.setAttribute("aria-pressed", String(open.value)); });
```

Poetic は Signals と相性がとてもいい形をしている。出力が「属性を 1 つ書く」「CSS 変数を 1 つ書く」という小さな単位に分かれていて、VDOM が要らないからだ。

- **得られるもの**:部分更新による N×M の復活([why-frameworks-won.md](why-frameworks-won.md))がなくなる。それぞれの属性が、自分の依存する値だけに反応する。
- **失うもの**:依存関係が暗黙になる(どの値を読んだかで決まる)。「なぜこの effect が動いたのか」を追いにくい。条件の中で読んだ値の扱いや effect の順序で、新しい種類のバグが生まれる。
- **それでも解決しないこと**:リストの作り直しには、結局 ID をキーにした照合が要る。Solid に `<For>` があるのはこのため。
- 道具は `@preact/signals-core` や `alien-signals` のような小さなもので足りる。TC39 にも Signals の提案がある。

### 段階 3：Solid などに移る

README にある移行の道。リストの照合まで面倒を見てもらえる。

---

## 4. おすすめ

- **段階 1 を標準にする**。「状態を変えたら `apply()` を呼ぶ」という約束を、「状態は `set` でしか変えられない」という**仕組み**に置き換えられる。規律に頼っていた部分が 1 つ減る。依存関係の追跡がないので、「何が描画を起こしたか」は今と同じくらい明らかなまま。
- **段階 2 は局所的に**。`apply()` が書く属性が多く、部分更新が増えてきた install にだけ入れれば十分。
- README の原則 3 は、「入口はいくつあってもよいが、出口は `apply()` の 1 か所」から、「**状態の変更は `set` の 1 か所、描画は予約されて `render()` の 1 か所**」に書き換えることになる(未反映)。

関連:[apply-and-render.md](apply-and-render.md)
