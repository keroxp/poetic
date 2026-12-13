# runtime のモジュールと、テストの対応

2026-12-11。1731 行の `src/runtime.ts` を `src/runtime/` の 25 モジュールに分けた。振る舞いは変えていない(分けた時点のテストは 731 件のまま、失敗 0。その後 main の W5 を取り込んで `error.ts` を足した)。公開の入口は `src/runtime/index.ts`(`createRoot` と型だけ。`ErrorInfo`・`RootOptions` を含む)。

## 分け方

依存は、起動 → 描き直し → 表・値 → 土台の向きに流れる。描き直しの中心(`update` / `each` / `when` / `start`)は互いを呼び合うので循環する。関数宣言だけでモジュールの先頭では何も実行しないので、循環しても評価の順序で壊れない。モジュール直下に置く定数は、そのモジュールの中でだけ使う。

文書に 1 つの状態のうち、複数のモジュールが書き換えるもの(`rootElement` と `rootPlaced`)は、`context.ts` の `docRoot` にまとめた。ほかの `let`(`watching`、`observer`、`depth`、`notifying`)は 1 つのモジュールの中だけで使う。

| 層 | モジュール | 持つもの |
| --- | --- | --- |
| 起動 | `root.ts` | `createRoot`。起動の失敗の巻き戻し |
| | `mount.ts` | `handle.mount`(`place`)と `Mounted` などの型 |
| | `start.ts` | インスタンスの起動(状態、ストア、子、最初の描画、connect) |
| 描き直し | `batch.ts` | 同期バッチでチャネル、描画、公開の購読通知を順に流す |
| | `update.ts` | `update`(同期の描き直し、通知)と `render` |
| | `table.ts` | 束縛の表と索引(W34)。変わった欄の記録だけを当て直す |
| | `bind.ts` | data-bind を DOM に書く(テキストと属性) |
| | `each.ts` | 一覧:キーの表、行の索引、複製・並べ替え・取り外し |
| | `when.ts` | 条件:`present`(要素)と `&&`(子のスタンザ) |
| | `values.ts` | 場所から値を引く。派生は 1 回の描き直しで 1 回 |
| | `initial.ts` | `defineInitial` の初期値を、要素を置いたときに 1 回だけフォームの欄に入れる(W18) |
| 境界 | `ownership.ts` | 持ち主の判定、mount の置き先の検査 |
| | `events.ts` | `data-on` の委譲(mount の置き場所に付ける)、`defineHandler` への DOM イベントの配達、イベントの扱い(`.on` の prevent・bubble、島の中で処理済みのイベント) |
| | `install.ts` | テンプレートと CSS の差し込み |
| | `channel-write.ts` | チャネルを `<html>` に書く・外す |
| 書き手の口 | `connect.ts` | connect の起動と `use(ハンドル)` |
| | `handle.ts` | 島の生の要素と、要素の取っ手 |
| | `rows-live.ts` | `use(rows)` |
| | `operation.ts` / `deps.ts` | 操作の名前の解決 / 子に渡す依存と、子の描き直しの判定 |
| | `state.ts` / `store.ts` / `task.ts` / `live.ts` | `defineState` の実体 / 名前を持たない共有ストアの実体 / `defineTask` / 外の購読の包み |
| | `command.ts` | 命令(`defineCommand`)の受け手の表と送信。送信は `start.ts` の操作 `$cmd番号`、受信は `connect.ts` の `use(command).handle` |
| 開発時 | `watch.ts` | 見張り(違反と描き直しの数え上げ) |
| 例外 | `error.ts` | 例外の境界(`guard` / `fail`)と `onError`(W5)。`update` / `start`(`startChild`)/ `state` / `connect` / `events` から呼ぶ |
| 共有 | `context.ts` | `Instance` などの型と、文書に 1 つの状態 |

## テストの対応

規則:モジュール `X.ts` のテストは `X.test.ts`。ほかの旧ファイルから移した分は `X.<由来>.test.ts`(`cross` は旧 `runtime-integration`、`root` はルートからの配置、`connect` / `state` は同名の旧ファイル)。同じファイルに寄せなかったのは、旧ファイルごとに補助関数の名前が同じで中身が違うため。専用のテストを持たないモジュールは `modules.test.ts` の表に、代わりに確かめるテストを書く(足し忘れはそのテストが落とす)。

| モジュール | テスト(件数) |
| --- | --- |
| `root.ts` | `root.test.ts`(4)、`root.cross.test.ts`(5) |
| `mount.ts` | `mount.test.ts`(50)、`mount.root.test.ts`(2)、`mount.cross.test.ts`(1) |
| `start.ts` | 専用なし(`connect.test.ts` の起動順、`store.test.ts`、`when.test.ts`・`each.test.ts` の子の起動) |
| `batch.ts` | `batch.test.ts` |
| `update.ts` | `update.test.ts`(5)、`update.connect.test.ts`(4。renders)、`update.cross.test.ts`(1) |
| `table.ts` | `table.bench.test.ts`(8。1000 件の計測と、行・条件の記録の当て直し) |
| `bind.ts` | `bind.test.ts`(19)、`bind.cross.test.ts`(3。SVG の `xlink:href`) |
| `each.ts` | `each.test.ts`(48)、`each.cross.test.ts`(1) |
| `when.ts` | `when.test.ts`(36) |
| `values.ts` | `values.test.ts`(4。defineDerived)、`values.cross.test.ts`(1) |
| `initial.ts` | `initial.test.ts`(9) |
| `ownership.ts` | `ownership.test.ts`(8) |
| `events.ts` | `events.test.ts`(46)、`events.cross.test.ts`(1) |
| `install.ts` | `install.test.ts`(4)、`install.cross.test.ts`(1) |
| `channel-write.ts` | `channel-write.test.ts`(7) |
| `connect.ts` | `connect.test.ts`(21) |
| `handle.ts` | `handle.test.ts`(22) |
| `rows-live.ts` | `rows-live.test.ts`(15)、`rows-live.cross.test.ts`(4) |
| `operation.ts` | `operation.test.ts`(1) |
| `deps.ts` | 専用なし(`mount.test.ts` の props、`each.test.ts` の行のスタンザ、`update.connect.test.ts` の「束縛が変わらない子は描き直さない」) |
| `state.ts` | `state.test.ts`(17) |
| `store.ts` | `store.test.ts`(8)、`store.cross.test.ts`(2) |
| `task.ts` | `task.test.ts`(36)、`task.cross.test.ts`(2) |
| `command.ts` | `command.test.ts`(8) |
| `live.ts` | `live.test.ts`(4) |
| `watch.ts` | `watch.test.ts`(22)、`watch.state.test.ts`(2) |
| `error.ts` | `error.test.ts`(旧 `runtime-error.test.ts`。W5 で main に入った分) |
| `context.ts` | 専用なし(型と置き場だけ) |
| テストの小道具 `src/testing/` | `src/testing/harness.test.ts`(16。旧 `runtime.test.ts`) |

## 分けた後に残ったこと

- 1 つの旧ファイルが複数のモジュールにまたがっていた分(特に `runtime-connect` の 84 件と `runtime-integration` の 45 件)は、題名で振り分けた。境目のテスト(例:`renders` の数え上げ)は、中心になるモジュールに置いてある。
- `*.cross.test.ts` は、旧 `runtime-integration` の「領域をまたぐ抜け」の補いを、1 件ずつ対応するモジュールに置いたもの。1〜2 件の小さなファイルが多いので、各モジュールの本体のテストに足す余地がある(補助関数の名前の衝突を直してから)。
- `update.ts` と `table.ts` のテストは薄い(描き直しの合流と計測が中心)。W34 の出どころ別の差分処理を進めるときに、表の当て直しの単体のテストを足す。
