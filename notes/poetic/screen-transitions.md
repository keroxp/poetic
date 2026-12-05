# 考察：DOM をどこまで HTML に書けるか。大規模な画面遷移はどうするか

> 問い：使う DOM をすべて最初から HTML に書くのは理想だが、どこまで徹底できるのか。SPA や MPA のように大規模な画面遷移を伴う場合はどうするか。

## 1. 原則 1 の読み方を正す

「使う DOM をすべて最初の HTML に書く」は、原則 1 の正しい読み方ではない。README は「**静的な**構造は HTML に」と書いていて、リストの行はすでに `row()` で作っている。徹底できる約束、徹底すべき約束は次の形である。

> **構造(マークアップ)を書き起こすのは HTML の仕事。JS がやるのは、選ぶ・複製する・移動する・意味を書き込むことだけ。**

こう読めば、マークアップの出どころは 3 つまで広げられる。

| 出どころ | 向いている対象 |
|---|---|
| 最初に読み込む HTML | 骨組み、数の少ない画面、ダイアログ |
| HTML 内の `<template>` | 繰り返す行、条件付きで出す部品、パラメータ付きの画面 |
| サーバーが返す HTML(ページ全体か断片) | 画面の数が多い場合、データで構造が変わる場合 |

今の `row()` で `createElement` を並べている部分も、`<template>` を複製して埋める形にすれば、原則 1 をもう一段徹底できる。

```html
<template id="tpl-row">
  <li class="row" tabindex="-1"><span class="title"></span><button class="star" aria-pressed="false">★</button></li>
</template>
```

```js
const tplRow = $("#tpl-row");
function row(item) {
  const el = tplRow.content.firstElementChild.cloneNode(true);
  el.dataset.id = item.id;
  $(".title", el).textContent = item.title;
  $(".star", el).setAttribute("aria-pressed", String(starred.has(item.id)));
  rows.set(item.id, el);
  return el;
}
```

`$()` は `root` を受け取り、見つからなければ例外を投げるので、テンプレートと JS のずれもすぐ見つかる。

---

## 2. 画面遷移：規模ごとの答え

### 2.1 MPA：いちばん素直に合う

1 画面を 1 つの HTML ファイルにして、それぞれに `main.js` を置く。これだけで「その画面の DOM は全部 HTML にある」が無理なく成り立つ。

- **共通の骨組みの重複**は、ビルド時のインクルードかサーバー側のテンプレートで解決する。「HTML に書く」は「手で書く」という意味ではない。
- **遷移の見た目**は、ドキュメントをまたぐ View Transitions(`@view-transition { navigation: auto; }`)で、CSS だけで SPA に近い動きになる。原則 4 の「見た目は CSS に」とも一致する。
- **体感の速さ**は、Speculation Rules による先読みと bfcache で補う。
- **画面をまたぐ状態**は、URL、`sessionStorage`、サーバーに置く。クロージャはページと一緒に消えるので、置き場所の分担がかえってはっきりする。

エディタ本体のような中心部分を除けば、多くのアプリでは「MPA + View Transitions」が Poetic の考え方をいちばん崩さない選択になる。

### 2.2 画面が少ない SPA(〜十数画面):全部 HTML に書いて切り替える

```html
<main>
  <section data-view="list">…</section>
  <section data-view="detail">…</section>
  <section data-view="settings">…</section>
</main>
```

```css
[data-view] { display: none; }
[data-route="list"]     [data-view="list"],
[data-route="detail"]   [data-view="detail"],
[data-route="settings"] [data-view="settings"] { display: block; }
```

```js
// ルーターは「意味」を 1 つ書くだけ(原則 4)
function apply() { root.dataset.route = routeFrom(location); }
navigation.addEventListener("navigate", event => {
  if (!event.canIntercept || event.hashChange || event.downloadRequest) return;
  event.intercept({ handler: async () => apply() });
});
apply();
```

- **現在の画面は URL が正**。原則 9 の「ブラウザが管理する状態は複製しない」をそのまま当てはめ、`location` から導いて JS 側に複製しない。
- 隠した画面は**作り直さずに残す**ので、スクロール位置や入力途中の内容が残る。画面単位で原則 7 を適用している形。
- 注意点
  - 隠れている画面のリスナー(グローバルなキー処理など)は、`data-route` を見て無視する。
  - 初期 HTML が重くなり始めたら、2.3 に移る目安。

### 2.3 画面が多い SPA、`/users/:id` のようなパラメータ付き:HTML を後から届ける

全部を最初の HTML に書くのは無理なので、「構造は HTML」を保ったまま**届けるタイミングを遅らせる**。

```js
// ビューは mount / dispose の形にする(install の「1 回だけ」を「画面ごと」に広げる)
const views = {
  user: () => import("./views/user.js"),   // JS も遅延読み込み
};

let current;
async function show(route) {
  current?.dispose();
  const html = await fetch(`/fragments/${route.name}?${route.query}`).then(r => r.text());
  outlet.replaceChildren(document.createRange().createContextualFragment(html));
  // または: outlet.replaceChildren($(`#tpl-${route.name}`).content.cloneNode(true));
  const { mount } = await views[route.name]();
  current = mount({ root: outlet, params: route.params });
}
```

```js
// views/user.js
export function mount({ root, params }) {
  const ac = new AbortController();
  const save = $(".save", root);           // root 内に限定して取得
  save.addEventListener("click", onSave, { signal: ac.signal });
  return { dispose: () => ac.abort() };
}
```

この規模で Poetic に足す必要があるのは次の 2 つ。

**(1) ライフサイクル。** `install()` が一生に 1 回呼ばれる前提を、`mount() → dispose()` に広げる。リスナー、ストアの購読、`MutationObserver` は `AbortController` でまとめて外す。README の落とし穴の表にある「リスナーのリーク」が、ここで一気に現実の問題になる。

**(2) 状態の置き場所を、遷移の観点で決め直す。** 「状態の 4 分類」に、遷移をまたぐかどうかの軸を足す。

| 状態 | 置き場所 |
|---|---|
| どの画面か、どの ID か | URL |
| 戻ったときに復元したいもの(スクロール位置、下書き) | `history.state` / `sessionStorage` |
| 画面をまたいで共有するもの | 共有ストア(③) |
| その画面の中だけのもの | `mount` のクロージャ。`dispose` と一緒に捨てる |

---

## 3. どこまで徹底できるか、の線引き

| 約束 | 画面の数との関係 |
|---|---|
| JS は構造を書き起こさない | 規模に関係なく守れる |
| 状態から DOM への出口は `apply()` の 1 か所 | 規模に関係なく守れる |
| 意味だけを書き、見た目は CSS に任せる | 規模に関係なく守れる |
| 最初の HTML に全部ある | MPA と少数画面の SPA では守れる。画面の多い SPA では `<template>` かサーバーの断片に移す |

### 限界を認める場面

フォームや詳細画面が数十あり、構造がデータでどんどん変わる業務アプリ。README の「向いていない場面」そのものである。

- Poetic のまま進むなら、サーバー側で HTML を描画する MPA(または htmx・Turbo のような断片の差し替え)に寄せるのが筋。
- クライアント側で頑張るなら、Solid や Preact + Signals を画面単位で入れるほうが、自前のテンプレートエンジンを育てるより安く済む。

---

## 4. 未検証・今後の課題

- 2.2 と 2.3 のルーターは、まだサンプルとして動かしていない。`samples/06-router` のような形で検証する余地がある。
- Navigation API とドキュメントをまたぐ View Transitions は、ブラウザごとの対応状況を確認してから採用する。
- `mount / dispose` を README の原則として正式に足すかどうかは、まだ決めていない。
