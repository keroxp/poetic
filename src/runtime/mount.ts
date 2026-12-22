// ルートの handle.mount:既存の DOM の要素の中に、スタンザを 1 つ追加する。

import { type ContextContract, type ContextEntry, type Def, type Feed, type Stanza, type StanzaProps, collectDefs, defOf, isLive } from "../define.ts";
import { renderStanza, toDOM } from "../render.ts";
import { type Instance, app, defs } from "./context.ts";
import { buildContextMap } from "./di.ts";
import { listenAt, listenFor } from "./events.ts";
import { install } from "./install.ts";
import { observeLive } from "./live.ts";
import { checkPlacement } from "./ownership.ts";
import { start } from "./start.ts";
import { update } from "./update.ts";
import { ensureWatch, runtimeWrite } from "./watch.ts";

/** mount の props。関数はそのまま、値は定数か、フィード(Feed) */
export type MountProps<N> = { readonly [K in keyof N]: N[K] extends (...args: any[]) => unknown ? N[K] : N[K] | Feed<N[K]> };
export interface MountOptions<N> {
  props?: MountProps<N>;
  /** このマウントとその子孫へ提供するコンテキスト(ルートの提供値を上書きできる) */
  context?: readonly ContextEntry<any>[];
  /** 中断したら外す */
  signal?: AbortSignal;
}
/** mount の第 3 引数。props に必須のフィールドがあれば、options と props を省けない */
export type MountArgs<N> = {} extends N
  ? [options?: MountOptions<N>]
  : [options: MountOptions<N> & { props: MountProps<N> }];
export interface Mounted {
  /** マウントしたスタンザのルート要素 */
  readonly element: Element;
  /** 止めて、DOM から外す。 */
  stop(): void;
}

/** スタンザごとの mount のテンプレート(1 回だけ作る) */
const mountTemplates = new Map<Def, DocumentFragment>();

/**
 * ルートの handle.mount の中身:既存の DOM の要素の中に、スタンザを 1 つ追加する。命令的なコードから少しずつ入れるための手段。
 * テンプレートはスタンザごとに 1 回だけ作り、マウントするたびにクローンする。props のフィード(Feed)が変わったら再描画する。
 * ルートが止まったら一緒に止まる
 */
export function place<S extends Stanza>(
  stanza: S,
  element: Element,
  options: MountOptions<StanzaProps<S>>,
  rootSignal: AbortSignal,
  rootContexts?: Map<ContextContract<any>, unknown>,
): Mounted {
  const def = defOf(stanza, false);
  checkPlacement(def, element);
  const contexts = buildContextMap(options.context, rootContexts);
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
  const signal = AbortSignal.any([app.signal, own.signal, rootSignal, ...(options.signal ? [options.signal] : [])]);
  const props = (options.props ?? {}) as Record<string, unknown>;
  if (!def.needs && Object.keys(props).length) throw new Error(`${def.id} はスタンザの引数で props を受け取っていないので、props は渡せません`);
  // もう中断されている signal なら、マウントしない(abort のリスナーは呼ばれないので、マウントすると残る)
  if (signal.aborted) return { element: root, stop: () => {} };
  // connect や props の購読が同期的に停止・失敗しても、配置した要素と購読をロールバックする。
  signal.addEventListener("abort", () => runtimeWrite(() => root.remove()), { once: true });
  let inst: Instance | undefined;
  try {
    element.append(root);
    // マウント先を委譲先にする。スタンザの connect のリスナーが先に動く。
    listenAt(element, signal);
    let deps: Record<string, unknown> | undefined;
    if (def.needs) {
      deps = {};
      for (const [name, value] of Object.entries(props)) {
        if (signal.aborted) break;
        if (isLive(value)) {
          Object.defineProperty(deps, name, { enumerable: true, get: () => value.get() });
          const changed = () => { if (inst) update(inst); };
          observeLive(value, changed, { signal });
        } else {
          deps[name] = value;
        }
      }
      Object.freeze(deps);
    }
    if (!signal.aborted) inst = start(def, root, signal, deps, undefined, contexts);
  } catch (error) {
    own.abort();
    throw error;
  }
  return { element: root, stop: () => own.abort() };
}
