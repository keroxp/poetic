// フォリオの handle.mount:既存の DOM の要素の中に、スタンザを 1 つ置く。

import { type Def, type LiveValue, type StanzaComponent, type StanzaProps, collectDefs, defOf, ensureDefined, isLive } from "../define.ts";
import { renderStanza, toDOM } from "../render.ts";
import { type Instance, app, defs } from "./context.ts";
import { listenAt, listenFor } from "./events.ts";
import { install } from "./install.ts";
import { adoptSubscribe } from "./live.ts";
import { checkPlacement } from "./ownership.ts";
import { start } from "./start.ts";
import { update } from "./update.ts";
import { ensureWatch, runtimeWrite } from "./watch.ts";

/** mount の props。関数はそのまま、値は定数か、変わる値(LiveValue) */
export type MountProps<N> = { readonly [K in keyof N]: N[K] extends (...args: any[]) => unknown ? N[K] : N[K] | LiveValue<N[K]> };
export interface MountOptions<N> {
  props?: MountProps<N>;
  /** 中断したら外す */
  signal?: AbortSignal;
}
/** mount の第 3 引数。props に必須の欄があれば、options と props を省けない */
export type MountArgs<N> = {} extends N
  ? [options?: MountOptions<N>]
  : [options: MountOptions<N> & { props: MountProps<N> }];
export interface Mounted {
  /** 置いたスタンザの根の要素 */
  readonly element: Element;
  /** 止めて、DOM から外す。defineStore しているストアの提供が終わったときも、同じように止まって外れる */
  stop(): void;
}

/** 定義ごとの mount のテンプレート(1 回だけ作る) */
const mountTemplates = new Map<Def, DocumentFragment>();

/**
 * フォリオの handle.mount の中身:既存の DOM の要素の中に、スタンザを 1 つ置く。命令的なコードから少しずつ入れるための入口。
 * テンプレートは定義ごとに 1 回だけ作り、置くたびに複製する。props の変わる値(LiveValue)が変わったら描き直す。
 * フォリオが止まったら一緒に止まる
 */
export function place<S extends StanzaComponent>(stanza: S, element: Element, options: MountOptions<StanzaProps<S>>, folio: AbortSignal): Mounted {
  const def = defOf(stanza, false);
  checkPlacement(def, element);
  if (ensureDefined(def).kind !== "stanza") throw new Error("mount できるのはスタンザです(フォリオは createRoot に渡します)");
  ensureWatch();
  collectDefs(def, defs);
  let template = mountTemplates.get(def);
  if (!template) {
    const rendered = renderStanza(def);
    install(rendered);
    template = toDOM(rendered.mounts[0]!.nodes);
    listenFor(template);
    mountTemplates.set(def, template);
  }
  const root = (template.firstElementChild!.cloneNode(true)) as Element;
  const own = new AbortController();
  const signal = AbortSignal.any([app.signal, own.signal, folio, ...(options.signal ? [options.signal] : [])]);
  const props = (options.props ?? {}) as Record<string, unknown>;
  if (!def.needs && Object.keys(props).length) throw new Error(`${def.id} は定義関数の引数で props を受け取っていないので、props は渡せません`);
  // もう中断されている signal なら、置かない(abort のリスナーは呼ばれないので、置くと残る)
  if (signal.aborted) return { element: root, stop: () => {} };
  element.append(root);
  // 置き場所を委譲の根にする。置き場所の祖先(既存のコード、島の中のライブラリ)が stopPropagation しても効く。
  // スタンザの根ではなく置き場所に付けるので、connect で要素に付けたリスナーは、今まで通り委譲より先に動く
  listenAt(element, signal);

  let inst: Instance | undefined;
  let deps: Record<string, unknown> | undefined;
  if (def.needs) {
    deps = {};
    for (const [name, value] of Object.entries(props)) {
      if (isLive(value)) {
        Object.defineProperty(deps, name, { enumerable: true, get: () => value.get() });
        adoptSubscribe(value)(() => { if (inst) update(inst); }, { signal });
      } else {
        deps[name] = value;
      }
    }
    Object.freeze(deps);
  }
  // 起動の途中で止まることがある(connect が、読んでいるストアの提供を終わらせる、など)。外す処理は起動の前に付ける
  signal.addEventListener("abort", () => root.remove(), { once: true });
  // 起動に失敗したら(ストアが提供されていない、など)、足した要素を外して投げ直す
  try { inst = start(def, root, signal, deps); }
  catch (error) { own.abort(); runtimeWrite(() => root.remove()); throw error; }
  return { element: root, stop: () => own.abort() };
}
