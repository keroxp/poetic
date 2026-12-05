# Poetic パターンの考察ノート

> stanza の前身である Poetic パターン(フレームワークなしで、クロージャの状態・手動の `apply()`・`data-*` 属性と CSS 変数で UI を組む書き方)について考えたノート。stanza の設計の理由になったので、経緯として残している。
>
> 手で書いたサンプル(`samples/`)と道具(`lib/poetic.ts`)は、stanza を正式な実装にしたときに消した。パターンの説明を書いていた README も、いまは stanza の説明になっている(パターンの説明は git の履歴の `af9f5bf` などにある)。ノートの中でそれらを指している箇所は、消したものを指している。

疑問から出発して考えたことを、トピックごとにまとめたもの。各ノートの末尾に、未検証の点や README にまだ反映していない点を書いている。

## 構造と画面

| ノート | 問い |
|---|---|
| [screen-transitions.md](screen-transitions.md) | DOM をどこまで HTML に書けるか。大規模な画面遷移(SPA / MPA)はどうするか |
| [first-render-cost.md](first-render-cost.md) | 起動は速いのに、設定ダイアログの初回描画が重いのはなぜか(Poem の事例) |

## 描画と状態

| ノート | 問い |
|---|---|
| [vdom-and-rebuilding.md](vdom-and-rebuilding.md) | 作り直しが重いから VDOM が生まれたのではないか |
| [reactivity.md](reactivity.md) | `apply()` は必ず呼び忘れる。リアクティブにしない理由は |
| [apply-and-render.md](apply-and-render.md) | `apply` と `render` は同じものか |
| [persistence.md](persistence.md) | 変更のたびに localStorage に書くのはアンチパターンか。保存の責務はどこに置くか |

## install の設計

| ノート | 問い |
|---|---|
| [install-vs-component.md](install-vs-component.md) | install とは何か。コンポーネントとどう違うか。attach とはどう違うか |
| [install-decomposition.md](install-decomposition.md) | install が責務を負いすぎている。どう分解できるか |
| [dynamic-views.md](dynamic-views.md) | 起動後に追加されるビューはどう配線するか。消えたときの副作用にどう備えるか |
| [ownership.md](ownership.md) | Rust の所有権は、ビューの設計に使えるか |

## 位置づけ

| ノート | 問い |
|---|---|
| [why-frameworks-won.md](why-frameworks-won.md) | Pure DOM はなぜ淘汰されたのか。続けてバグが生まれない根拠はあるか |
| [declarative-ui.md](declarative-ui.md) | 「宣言的でない UI」とは何か(README 9 章に反映済み) |
| [functional.md](functional.md) | Poetic は関数型なのか |
| [security.md](security.md) | data-* と CSS 変数に状態を書くと、DevTools で壊されやすくならないか |

## 新しい構文

| ノート | 問い |
|---|---|
| [stanza の最初の設計](../stanza/design.md) | data-* と CSS 変数による伝達を文法にできないか。HTML・CSS・JS を 1 つの正しい TSX にまとめる単位(stanza)をどう定義するか |

## 横断する結論

- 守るべき不変条件は「**JS は構造を書き起こさない**」「**表示は状態だけで決まる(冪等で、履歴に依存しない)**」の 2 つ。
- 「`apply()` を呼ぶ」という約束は、`createState` のような**仕組み**に置き換えるべき([reactivity.md](reactivity.md))。
- 保存は描画や install から外し、**状態の購読者として配線する**。一時的な状態は保存する状態に入れない([persistence.md](persistence.md))。
- install は**先に機能で縦に切り、大きいものだけ層で横に切る**(model、state、view、interactions、persistence、配線)([install-decomposition.md](install-decomposition.md))。
- 後から増えるビューは `attach → detach` にし、寿命を **1 つの `AbortSignal`** で表す。作成と破棄は**所有者が状態の差分から**決める([dynamic-views.md](dynamic-views.md))。
- install と attach の違いは DOM の有無ではなく**寿命と所有者**。寿命は親子の木にし、借りる側は ID か期限付きの貸し出しで持つ(Rust の所有権の考え方)([install-vs-component.md](install-vs-component.md)、[ownership.md](ownership.md))。
- クライアントは信頼の境界ではない。守るべきは **DOM を入力として読む箇所の堅牢性**と、**属性と CSS 変数が CSS から読めることによる露出**(秘密を書かない、CSS は許可制、CSP)([security.md](security.md))。
- 規律に頼る部分は、**テストと lint で検査できる性質**に変える([why-frameworks-won.md](why-frameworks-won.md))。
- 「HTML に最初から書く」は、描画のコストを消すのではなく、**初めて表示されるときまで先送りする**([first-render-cost.md](first-render-cost.md))。
- 新しい構文 stanza では、状態を写す**型付きのチャネル**を中心に置き、書き手を 1 人に限る。道具は**大文字なら宣言、小文字なら登録**。子は置けば動き、寿命は `active`、`present`、`attach` で所有者が決める([../stanza/design.md](../stanza/design.md)。その後の変化は [../stanza/log.md](../stanza/log.md))。
