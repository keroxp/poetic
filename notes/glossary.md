# 用語の整理の記録

使わないと決めた語と、その置き換え先。いまの用語の正本は [GLOSSARY.md](../GLOSSARY.md)。
1〜3 章の「使わない語」は、文書・例外メッセージ・コメントでは置き換え済み。新しく書くときも使わない。

## 1. 置き換える語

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

## 2. 意味を分ける語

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
| | `onclick` などに書けるものの総称(アクション、props の関数、`task.run`、`command.send`) | アクション。専用の語は作らない | action |
| | ユーザーのクリックや入力 | 操作 | user interaction |
| 依存 | 親から受け取るもの | props | props |
| | `createContext` で渡すもの | コンテキスト | context |
| | 値の変化を追う関係 | 依存関係 | dependency |
| 実体 | `use(handle)` で得るもの | `use()` の戻り値 | value returned by `use()` |
| | インスタンスごとの状態と DOM | インスタンス | instance |
| 置く | JSX に `<X />` と書く | 配置する | place |
| | `mount` を呼ぶ | マウントする | mount |
| | 条件が真になって DOM に入る | 配置する | place |
| 外す | スタンザを止めて DOM から除く | アンマウントする | unmount |
| | 属性や要素を除く | 削除する | remove |
| | 購読をやめる | 購読解除する | unsubscribe |
| 置き場所、置き先 | JSX で `<X />` を書いた所 | 「JSX の属性」「親」などと書き、専用の語は作らない | |
| | `mount` に渡す要素 | マウント先 | mount target |
| | 一覧の行の親要素ごとに持つレコード(内部の `EachSite`) | 行コンテナ | row container |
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

## 3. ランタイム内部の語

ソースのコメントと [design.md](design.md) だけで使う。ユーザー向けの文書には書かない。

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

## 4. 決めていないこと

コードの変更を伴うので、用語の整理とは分けて決める。

- **`watch` が 2 つある。**公開 API の `watch`(`src/runtime/observe.ts`)と、開発時の DOM 変更検査(`src/runtime/watch.ts`)は別のもの。`Table.watch` もある。内部の 2 つを改名すれば衝突しない。
- **props の内部名が `needs` と `deps` に分かれている**(`data-stanza-needs`、`Def.needs`、`Instance.deps`)。
- **例の変数名 `view`。**[RULES.md](../RULES.md) は `defineDerived` の戻り値を `view` と名付けており、ブループリントの `view` と紛らわしい。
