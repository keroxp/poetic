# 用語集(Glossary)

Poetic の文書、コメント、例外メッセージで使う用語を、日本語と英語の対で決める。

- **一般的な用語があるものは、それを使う。**直訳や言い換えで新しい語を作らない。
- **Poetic 固有の語は、ここに載せたものだけ。**増やすときは、先にここに足す。
- **1 つの語に 1 つの意味。**
- 日本語の語が API と対応するときは、API の名前に合わせる。

## 構成要素

| 日本語 | English | コード | 意味 |
|---|---|---|---|
| スタンザ | stanza | `Stanza` | UI の単位。HTML・CSS・振る舞いをまとめた関数。初めて使われるときに 1 回だけ実行され、ブループリントを返す。他のフレームワークのコンポーネントに当たる |
| ブループリント | blueprint | `Blueprint` | スタンザの戻り値 `{ view, style, connect }`。1 回だけ決まり、すべてのインスタンスがこれをもとに作られる。デファイナで定義した状態などは含まない |
| インスタンス | instance | `Instance`(内部) | テンプレートをクローンして配置した、スタンザ 1 つ分の実行時の状態と DOM |
| テンプレート | template | `view`、`html` | スタンザごとに 1 回だけ生成し、インスタンスごとにクローンする DOM |
| ルート | root | `createRoot`、`RootHandle` | 文書に 1 つの起点。マウントしたスタンザとチャネルを管理する。DOM の要素を指すときは「ルート要素」と書く |
| ルート要素 | root element | `:scope` | スタンザの `view` や一覧の行の、最上位の要素 |
| マウント | mount | `root.mount`、`Mounted` | 既存の DOM 要素の中にスタンザを追加すること |
| マウント先 | mount target | `mount` の第 2 引数 | スタンザを追加する既存の要素。イベント委譲のリスナーもここに付く |
| Island | island | `Island`、`IslandElement` | 中の DOM をランタイムが管理しない要素。外部ライブラリや `contenteditable` に使う |
| スロット | slot | `Slot` | 親から渡された子要素を描画する位置 |
| 子要素 | children | `children` | `<X>…</X>` の間に書いてスタンザに渡し、スロットに描画されるもの。所有者は、受け取ったスタンザではなく、書いたスタンザ |

## デファイナとハンドル

スタンザの中で**デファイナ**を呼ぶと**ハンドル**が返り、`use(handle)` でインスタンスごとの値を得る。

| 日本語 | English | コード | 意味 |
|---|---|---|---|
| デファイナ | definer | `defineState`、`defineRef` など。型は `Definers`(内部) | `define*` という名前の関数の総称。スタンザの中で呼ぶと、そのスタンザに項目を 1 つ足し、それを指すハンドルを返す。`defineName` だけは、CSS で使う一意な名前の文字列を返す |
| ハンドル | handle | `StoreHandle`、`TaskHandle` など | デファイナの戻り値。状態、アクション、ref、タスクなどを指す参照で、値ではない。`props` もハンドル。`defineHandler` のハンドルは JSX のイベント専用で、`use` できない |
| 要素ハンドル | element handle | `ElementHandle`、`InputHandle` など | `use(ref)` が返す、操作を制限した DOM 要素のラッパー。単に「ハンドル」とは略さない |
| ref | ref | `defineRef` | マークアップの要素への参照 |
| props | props | `Props` | 親から受け取る値とコールバック |
| 状態 | state | `defineState` | インスタンスごとの値。アクションだけが変更できる |
| アクション | action | `defineState`、`createStore` の `actions` | 状態を変更する唯一の手段。`(state, ...args) => 新しい state` の純粋関数で定義する。`onclick={actions.toggle}` と書いた時点では呼ばれず、イベントが起きたときに、そのインスタンスの関数が呼ばれる。自分で呼ぶときは `connect` などで `use(actions).toggle()` と書く。イベントに書くときは、props の関数、`task.run`、`command.send` もまとめてアクションと呼ぶ |
| 派生値 | derived value | `defineDerived` | 状態、props、ストアから計算した値 |
| 一覧 / 行 | list / row | `defineEach`、`rows.map`、`row.each` | 配列から描画する繰り返しと、その 1 項目分の DOM |
| キー | key | `RowKey` | 行を識別する値。再描画で行を再利用するために使う |
| 初期値 | initial value | `defineInitial` | フォームコントロールに、配置時に 1 回だけ設定する値 |
| タスク | task | `defineTask` | 非同期処理の宣言。`pending` と `error` を持つ |
| イベントハンドラ | event handler | `defineHandler` | DOM イベントを受け取る関数 |
| connect | connect | `connect` | 初回描画の後に、インスタンスごとに 1 回呼ばれる命令的な処理 |
| ツール | tool | `ConnectTools`、`HandlerTools` | `connect` と `defineHandler` の関数が第 1 引数で受け取る `use`、`signal` など。`unsafeElement` は `connect` だけが受け取る。デファイナはツールと呼ばない |

## バインディングと描画

| 日本語 | English | コード | 意味 |
|---|---|---|---|
| バインディング | binding | `state.bind.x`、`row.bind.x` | 状態などの値と、DOM の属性・テキスト・プロパティとの結び付き。動詞は「バインドする」(bind) |
| 条件付き描画 | conditional rendering | `present` | 条件が成り立つ間だけ、要素やスタンザを DOM に置くこと |
| テンプレート生成 | template generation | `checkView` | `view` からスタンザごとに 1 回テンプレートを作ること。ここで投げる例外は「テンプレート生成エラー」 |
| 初回描画 | initial render | | インスタンスに最初に状態を反映すること。`connect` の前に終わる |
| 再描画 | re-render | | 状態の変化を DOM に反映すること。テンプレートは作り直さず、変わったバインディングだけを更新する |
| バッチ | batch | `batch` | 複数の変更を、1 回の再描画にまとめること |
| 購読 | subscription | `subscribe` | 値の変化の通知を受けること。やめることは「購読解除」(unsubscribe) |
| セレクターによる購読 | selector subscription | `watch` | 選んだ値が変わったときだけ通知を受けること |

## 共有と通信

| 日本語 | English | コード | 意味 |
|---|---|---|---|
| ストア | store | `createStore`、`defineStore` | 複数のスタンザで共有する状態とアクション |
| チャネル | channel | `createChannel` | 状態を `<html>` の `data-*` 属性と CSS 変数に反映する仕組み。値は CSS だけが読む。メッセージの送受信ではない |
| コマンド | command | `createCommand`、`defineCommand` | スタンザに送る一度きりの指示。状態には残らない |
| コンテキスト | context | `createContext`、`defineContext` | マウント時に 1 回だけ解決する依存性注入(DI)。React の Context と違い、再描画を起こさない |
| 契約 | contract | `CommandContract`、`ContextContract` | 送る側と受ける側が共有する、名前と型の定義。コンテキストは既定値も持てる |
| フィード | feed | `Feed` | `get` で今の値を読め、`subscribe` で変化を購読できるもの。`mount` の props、チャネルの `from`、`watch` に渡す。ストアもこれに当たる |
