// ブラウザでの実体。静的な index.html に、スタンザを置いて動かす。
// - createRoot(App, el?):文書に 1 つのルート(シングルトン)。view があれば既存の <html> / <body> を根として引き継ぎ、根の直下にスタンザを足す
// - handle.mount(X, el, { props }):フォリオに属するスタンザを、既存の DOM の要素の中に 1 つ置く(離れた場所、後からできる要素)
// 要素は定義ごとに 1 回だけ createElement で作り(render.ts の toDOM)、インスタンスは cloneNode で複製して置く。HTML は解析しない。
// その後に書くのは data-bind の属性と、チャネルの属性・CSS 変数だけ。
// 描き直しは同期:アクションから戻った時点で DOM は新しい状態に揃っている。
//
// モジュールの分け方(テストは同じ名前の *.test.ts が対応する。対応表は notes/stanza/runtime-modules.md):
//   起動      root(createRoot)/ mount(handle.mount)/ start(インスタンスの起動)
//   描き直し  update(状態 → 描き直し)/ table(束縛の表)/ bind / each / when / values
//   境界      ownership(持ち主)/ events(委譲)/ install(テンプレートと CSS)/ channel-write(<html> への書き込み)
//   書き手の口 connect / handle / rows-live / operation / deps / state / store / task / live
//   開発時    watch(見張り)/ error(例外の境界。onError)
//   共有      context(型と、文書に 1 つの状態)

export { createRoot, type RootHandle } from "./root.ts";
export type { ErrorInfo, ErrorPhase, RootOptions } from "./error.ts";
export type { MountArgs, MountOptions, MountProps, Mounted } from "./mount.ts";
export type { LiveValue } from "../define.ts";
