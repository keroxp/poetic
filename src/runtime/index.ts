// ブラウザでの実体。静的な index.html に、スタンザを置いて動かす。
// - createRoot(options?):文書に 1 つのルート。チャネルの接続を管理する
// - handle.mount(X, el, { props }):ルートに属するスタンザを、既存の DOM の要素の中に 1 つ置く(離れた場所、後からできる要素)
// 要素は定義ごとに 1 回だけ createElement で作り(render.ts の toDOM)、インスタンスは cloneNode で複製して置く。HTML は解析しない。
// その後に書くのは data-bind の属性と、チャネルの属性・CSS 変数だけ。
// 描き直しは同期。単独のアクションまたは外側の batch から戻るまでに DOM が揃う。
//
// モジュールの分け方(テストは同じ名前の *.test.ts が対応する。構成は notes/design.md の 14 章):
//   起動      root(createRoot)/ mount(handle.mount)/ start(インスタンスの起動)
//   描き直し  batch(描画と通知の順序)/ update(状態 → 描き直し)/ table(束縛の表)/ bind / each / when / values
//   境界      ownership(持ち主)/ events(委譲)/ install(テンプレートと CSS)/ channel-write(<html> への書き込み)
//   書き手の口 connect / handle / rows-live / operation / deps / state / task / live
//   開発時    watch(見張り)/ error(例外の境界。onError)
//   共有      context(型と、文書に 1 つの状態)

export { batch } from "./batch.ts";
export { createRoot, type RootHandle } from "./root.ts";
export { watch, type WatchOptions } from "./observe.ts";
export type { ErrorInfo, ErrorPhase, RootOptions } from "./error.ts";
export type { MountArgs, MountOptions, MountProps, Mounted } from "./mount.ts";
export type { LiveValue } from "../define.ts";
