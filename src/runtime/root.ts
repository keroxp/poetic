// createRoot:文書に 1 つのルート。

import { type FolioComponent, type IslandElement, type StanzaComponent, type StanzaProps, defOf, reachableDefs } from "../define.ts";
import { renderFolio, rootTag, toDOM } from "../render.ts";
import { clearSlots } from "./channel-write.ts";
import { app, defs, docRoot } from "./context.ts";
import { listenAt, listenFor } from "./events.ts";
import { install } from "./install.ts";
import { type MountArgs, type Mounted, place } from "./mount.ts";
import { start } from "./start.ts";
import { ensureWatch, runtimeWrite } from "./watch.ts";
import { type RootOptions, setErrorSink } from "./error.ts";

export interface RootHandle {
  /** 引き継いだ根の要素(<html> / <body>)。view のないフォリオは null */
  readonly element: Element | null;
  /**
   * スタンザを 1 つ、要素の中に置く。置いたスタンザはこのフォリオに属し、フォリオのストアとチャネルを読む。
   * 置けるのは、どのスタンザも描いていない要素(静的な HTML、既存のコードの要素、フォリオの根)か、島(Island)の中だけ。
   * フォリオの stop で一緒に止まる
   */
  mount<S extends StanzaComponent>(stanza: S, element: Element | IslandElement, ...options: MountArgs<StanzaProps<S>>): Mounted;
  /** 止めて、置いたスタンザ(根の直下、mount)と、<html> に書いたチャネルの値を外す(根の要素と静的な DOM はそのまま) */
  stop(): void;
}

/**
 * ルート(文書に 1 つのシングルトン)を作る。
 * - view のあるフォリオ:el は既存の <html> か <body> で、App の根と同じタグにする。根の要素は作らずに引き継ぎ、
 *   view の根の直下の子を根の末尾に足す。それ以外の DOM は管理しない。
 * - view のないフォリオ(置き場所だけ):el は渡さない。戻り値の mount で、要素ごとにスタンザを置く。
 * どちらも、App のチャネルは <html> に書く。
 */
export function createRoot(App: FolioComponent, options?: RootOptions): RootHandle;
export function createRoot(App: FolioComponent, el: Element, options?: RootOptions): RootHandle;
export function createRoot(App: FolioComponent, elOrOptions?: Element | RootOptions, maybeOptions?: RootOptions): RootHandle {
  const el = typeof Element !== "undefined" && elOrOptions instanceof Element ? elOrOptions : undefined;
  const options = (el ? maybeOptions : elOrOptions as RootOptions | undefined) ?? {};
  if (options.onError !== undefined && typeof options.onError !== "function") throw new TypeError("createRoot の onError には関数を渡します");
  const def = defOf(App);
  if (def.kind !== "folio") throw new Error(`${def.id}: createRoot には kind: "folio" を返すフォリオを渡します`);
  if (docRoot.element) throw new Error("ルートは文書に 1 つです。createRoot は 1 回だけ呼べます。ほかの場所には、戻り値の mount で置きます");
  const tag = rootTag(def);
  if (tag === undefined && el) throw new Error(`${def.id}: view のないフォリオには根を渡しません(createRoot(App))。スタンザは戻り値の mount で置きます`);
  if (tag !== undefined && el?.localName !== tag) throw new Error(`${def.id}: 根は <${tag}> なので、createRoot には document.${tag === "html" ? "documentElement" : "body"} を渡します(${el ? `渡されたのは <${el.localName}>` : "渡されていません"})`);
  // view のないフォリオの根は、文書の外の要素(インスタンスの置き場所。中身は持たない)
  const root = el ?? document.createElement("poetic-folio");
  ensureWatch();
  const rendered = renderFolio(App, defs);
  // 子孫が defineStore するストアを、フォリオが提供しているか
  const offered = new Set(def.provides.map(p => p.store));
  for (const d of reachableDefs(def)) {
    for (const store of d.stores) {
      if (!offered.has(store)) throw new Error(`${d.id}: ストア ${store.name} を使っていますが、フォリオ ${def.id} が提供していません。stores に ${store.name}.from(state, actions) を書きます`);
    }
  }
  docRoot.element = root;
  setErrorSink(options.onError);
  const placed: Node[] = [];
  docRoot.placed = placed;
  const own = new AbortController();
  const signal = AbortSignal.any([app.signal, own.signal]);
  const remove = () => runtimeWrite(() => {
    for (const node of placed) (node as ChildNode).remove();
    root.removeAttribute("data-stanza");
    clearSlots(document.documentElement);
    docRoot.element = null;
    setErrorSink(undefined);
    docRoot.placed = [];
  });
  // 起動の途中で止まることがある(子の connect が、読んでいるストアの提供を終わらせる、など)。後片付けは起動の前に付ける
  own.signal.addEventListener("abort", remove, { once: true });
  // 起動に失敗したら(子の connect が投げる、など)、置いたものを外して元に戻し、投げ直す。直してからもう一度 createRoot できる
  try {
    // 委譲のリスナーは根に付ける(document ではない)。根の外の祖先が stopPropagation しても効く
    listenAt(root, signal);
    install(rendered);
    runtimeWrite(() => {
      for (const { nodes } of rendered.mounts) {
        const fragment = toDOM(nodes);
        listenFor(fragment);
        placed.push(...fragment.childNodes);
        root.append(fragment);
      }
      root.setAttribute("data-stanza", def.id);
    });
    start(def, root, signal, undefined);
  } catch (error) {
    own.abort();   // 置いたものを外し(remove)、起動した分のインスタンスと、提供したストアを片付ける
    throw error;
  }
  return {
    element: el ?? null,
    mount: (stanza, element, ...options) => {
      if (signal.aborted) throw new Error(`${def.id}: 止めたフォリオには mount できません。createRoot し直します`);
      // 島の要素も実行時はただの Element(IslandElement は書き込みの口を型から外しただけ)
      return place(stanza, element as Element, options[0] ?? {}, signal);
    },
    stop: () => own.abort(),
  };
}
