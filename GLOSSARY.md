# 用語集(Glossary)

Poetic の文書、コメント、例外メッセージで使う用語を、日本語と英語の対で決める。

- **一般的な用語があるものは、それを使う。**直訳や言い換えで新しい語を作らない。
- **Poetic 固有の語は 1 章に載せたものだけ。**増やすときは、先にここに足す。
- **1 つの語に 1 つの意味。**意味が分かれていた語は 3 章で分けた。
- 日本語の語が API と対応するときは、API の名前に合わせる。

既存の文書とソースには、まだ 2〜4 章の「使わない語」が残っている。

## 1. Poetic の用語

### 構成要素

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

### デファイナとハンドル

スタンザの中で**デファイナ**を呼ぶと**ハンドル**が返り、`use(handle)` でインスタンスごとの値を得る。

| 日本語 | English | コード | 意味 |
|---|---|---|---|
| デファイナ | definer | `defineState`、`defineRef` など。型は `Definers`(内部) | `define*` という名前の関数の総称。スタンザの中で呼ぶと、そのスタンザに項目を 1 つ足し、それを指すハンドルを返す。`defineName` だけは、CSS で使う一意な名前の文字列を返す |
| ハンドル | handle | `StoreHandle`、`TaskHandle` など | デファイナの戻り値。状態、アクション、ref、タスクなどを指す参照で、値ではない。`props` もハンドル。`defineHandler` のハンドルは JSX のイベント専用で、`use` できない |
| 要素ハンドル | element handle | `ElementHandle`、`InputHandle` など | `use(ref)` が返す、操作を制限した DOM 要素のラッパー。単に「ハンドル」とは略さない |
| ref | ref | `defineRef` | マークアップの要素への参照 |
| props | props | `Props` | 親から受け取る値とコールバック |
| 状態 | state | `defineState` | インスタンスごとの値。アクションだけが変更できる |
| アクション | action | `defineState`、`createStore` の `actions` | 状態を変更する唯一の手段。`(state, ...args) => 新しい state` の純粋関数で定義する |
| 派生値 | derived value | `defineDerived` | 状態、props、ストアから計算した値 |
| 一覧 / 行 | list / row | `defineEach`、`rows.map`、`row.each` | 配列から描画する繰り返しと、その 1 項目分の DOM |
| キー | key | `RowKey` | 行を識別する値。再描画で行を再利用するために使う |
| 初期値 | initial value | `defineInitial` | フォームコントロールに、配置時に 1 回だけ設定する値 |
| タスク | task | `defineTask` | 非同期処理の宣言。`pending` と `error` を持つ |
| イベントハンドラ | event handler | `defineHandler` | DOM イベントを受け取る関数 |
| connect | connect | `connect` | 初回描画の後に、インスタンスごとに 1 回呼ばれる命令的な処理 |
| ツール | tool | `ConnectTools`、`HandlerTools` | `connect` と `defineHandler` の関数が第 1 引数で受け取る `use`、`signal` など。`unsafeElement` は `connect` だけが受け取る。デファイナはツールと呼ばない |

### バインディングと描画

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

### 共有と通信

| 日本語 | English | コード | 意味 |
|---|---|---|---|
| ストア | store | `createStore`、`defineStore` | 複数のスタンザで共有する状態とアクション |
| チャネル | channel | `createChannel` | 状態を `<html>` の `data-*` 属性と CSS 変数に反映する仕組み。値は CSS だけが読む。メッセージの送受信ではない |
| コマンド | command | `createCommand`、`defineCommand` | スタンザに送る一度きりの指示。状態には残らない |
| コンテキスト | context | `createContext`、`defineContext` | マウント時に 1 回だけ解決する依存性注入(DI)。React の Context と違い、再描画を起こさない |
| 契約 | contract | `CommandContract`、`ContextContract` | 送る側と受ける側が共有する、名前と型だけの定義 |
| フィード | feed | `Feed` | `get` で今の値を読め、`subscribe` で変化を購読できるもの。`mount` の props、チャネルの `from`、`watch` に渡す。ストアもこれに当たる |

## 2. 置き換える語

一般的な用語があるもの。左の語は使わない。

| 使わない語 | 日本語 | English |
|---|---|---|
| 束縛、束縛する | バインディング、バインドする | binding, bind |
| 島 | Island | island |
| 取っ手 | 要素ハンドル | element handle |
| 定義関数 | スタンザ | stanza |
| 定義(`{ view, style, connect }`) | ブループリント | blueprint |
| 道具(`defineState` など) | デファイナ | definer |
| 道具(`connect`、`defineHandler` に渡る `use` など) | ツール | tool |
| 道具(テスト) | テストユーティリティ | test utility |
| 差し込み口 | スロット | slot |
| 中身(スロットに渡すもの) | 子要素 | children |
| 枠(`Slot` を持つスタンザ) | ラッパー | wrapper |
| 描き直し、描き直す | 再描画、再描画する | re-render |
| 描画エラー | テンプレート生成エラー | template generation error |
| 見張り | 開発時の DOM 変更検査 | dev-mode DOM mutation check |
| 命令 | コマンド | command |
| 遷移(状態) | アクション。関数の形を言うときは「状態遷移関数」 | action, transition function |
| 置き換える型(状態) | イミュータブルな更新 | immutable update |
| 差分プロパティ同期 | プロパティのバインディング | property binding |
| 明示的セレクタ購読 | セレクターによる購読 | selector subscription |
| 静的な依存 | コンテキスト | context |
| 根、根の要素 | ルート要素 | root element |
| 包み要素 | ラッパー要素 | wrapper element |
| 生の要素 | DOM 要素 | DOM element |
| 断片(`<>…</>`) | フラグメント | fragment |
| 複製 | クローン | clone |
| 使い回す(行) | 再利用する | reuse |
| 持ち主 | 所有者 | owner |
| 導入先 | ホストアプリ | host app |
| 泡立つ、泡立たない | バブリングする、しない | bubble, non-bubbling |
| 捕獲、捕獲段階 | キャプチャ、キャプチャフェーズ | capture, capture phase |
| 捕捉(ポインタ) | ポインターキャプチャ | pointer capture |
| 配る、配達、配送(イベント) | ディスパッチ | dispatch |
| 標的 | ターゲット | event target |
| 影の中 | Shadow DOM の中 | inside shadow DOM |
| 大域 | グローバル | global |
| 束(ビルド結果) | バンドル | bundle |
| 逃がす | エスケープする | escape |
| 閉包 | クロージャ | closure |
| 代わりの手 | フォールバック | fallback |
| 後片付け | クリーンアップ | cleanup |
| 巻き戻し | ロールバック | rollback |
| 写し、写す(チャネル) | 反映、反映する | reflection, reflect |
| 外の値、変わる値(`Feed`) | フィード | feed |
| 知らせる | 通知する | notify |
| 失敗の知らせ(`task.bind.error`) | エラーメッセージ | error message |
| 印(テンプレート、型) | マーカー | marker |

## 3. 意味を分ける語

1 つの語が複数の意味で使われていたもの。意味ごとに別の語にする。

| 語 | 意味 | 日本語 | English |
|---|---|---|---|
| スタンザ | UI の単位。関数そのもの | スタンザ | stanza |
| | 画面に置かれた 1 つ分(「スタンザが止まる」「スタンザを描き直す」) | インスタンス | instance |
| 欄 | ブループリントの `view` / `style` / `connect` | フィールド | field |
| | オブジェクトのプロパティ | フィールド | field |
| | フォームの入力欄 | フォームコントロール | form control |
| | 「定義に欄を設ける」 | ハンドルを定義する | define a handle |
| 操作 | 状態を変更する関数 | アクション | action |
| | props で受け取った関数 | コールバック | callback |
| | `onclick` などに書ける参照の総称(アクション、コールバック、`task.run`、`command.send`) | アクション参照 | action reference |
| | 利用者のクリックや入力 | 操作 | user interaction |
| 依存 | 親から受け取るもの | props | props |
| | `createContext` で渡すもの | コンテキスト | context |
| | 値の変化を追う関係 | 依存関係 | dependency |
| 実体 | `use(handle)` で得るもの | `use()` の戻り値 | value returned by `use()` |
| | インスタンスごとの状態と DOM | インスタンス | instance |
| 置く | JSX に `<X />` と書く | 配置する | place |
| | `mount` を呼ぶ | マウントする | mount |
| | 条件が真になって DOM に入る | 挿入する | insert |
| 外す | スタンザを止めて DOM から除く | アンマウントする | unmount |
| | 属性や要素を除く | 削除する | remove |
| | 購読をやめる | 購読解除する | unsubscribe |
| 置き場所、置き先 | JSX で `<X />` を書いた所 | 配置箇所 | placement site |
| | `mount` に渡す要素 | マウント先 | mount target |
| | 一覧の行の親要素(内部の `EachSite`) | 行コンテナ | row container |
| 置いた側、書いた側 | `<X />` を書いたスタンザ | 親スタンザ | parent stanza |
| | スロットに渡す子要素を書いたスタンザ | 所有者 | owner |
| 書き手 | スタンザを書く開発者 | 開発者 | author |
| | チャネルに値を渡すもの | 書き込み元 | writer |
| 利用者 | アプリを使う人 | ユーザー | user |
| 入口 | アプリの起動スクリプト | エントリーポイント | entry point |
| | `createRoot` の対応ブラウザの判定 | 対応ブラウザの判定 | browser support check |
| 元、出どころ | 派生値や一覧の計算元 | ソース | source |
| 起動 | `createRoot` とマウント | 起動 | startup |
| | インスタンスを動かし始める | インスタンスの初期化 | instance initialization |
| 種類(チャネル) | `px`、`color`、`oneOf` など | 値の型 | value type |
| 単位 | CSS の `px`、`rem` など | 単位 | unit |
| | 行や条件ごとのレコードのまとまり(内部の `UnitNode`) | ユニット | unit node |

## 4. ランタイム内部の語

ソースのコメントと [notes/design.md](notes/design.md) だけで使う。利用者向けの文書には書かない。

| 使わない語 | 日本語 | English | コード |
|---|---|---|---|
| 記録 | レコード | record | `Rec` |
| 行の記録 | 行グループ | row group | `Rec.group`、`GroupBind` |
| 束縛の表 | バインディングテーブル | binding table | `Table` |
| 索引 | インデックス | index | `Table.watch`、`Table.rowRecs` |
| 段取り | プラン | plan | `PlanEntry`、`RootEntry` |
| 群 | グループ | group | `EqGroup` |
| 場所(バインディングの) | パス | path | `Binding.path`、`ParsedPath` |
| 当て直す | 更新する | update | `flushPending` |
| 行を合わせる | 差分適用 | reconcile | `reconcile` |
| 書き手の口 | 公開 API 層 | public API layer | `connect`、`handle` など |

## 5. 決めていないこと

コードの変更を伴うので、用語の整理とは分けて決める。

- **`watch` が 2 つある。**公開 API の `watch`(`src/runtime/observe.ts`)と、開発時の DOM 変更検査(`src/runtime/watch.ts`)は別のもの。`Table.watch` もある。内部の 2 つを改名すれば衝突しない。
- **props の内部名が `needs` と `deps` に分かれている**(`data-stanza-needs`、`Def.needs`、`Instance.deps`)。
- **例の変数名 `view`。**RULES.md は `defineDerived` の戻り値を `view` と名付けており、ブループリントの `view` と紛らわしい。
- **古い語が残っている。**[RULES.md](RULES.md) 5 章の「8 章の attach」は、参照先の説明がない。`src/runtime/` の `table.ts`、`when.ts`、`context.ts` のコメントの「条件 `&&`」は、使えなくなった書き方を指す(今は `present`)。`src/render.ts` の例外の「Refs のハンドル」「Actions のハンドル」に当たる API はない(今は `defineRef` と `defineState`)。
