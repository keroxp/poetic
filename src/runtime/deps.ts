// 子に渡す props(JSX の属性から作る)と、親のバインディングを受け取る子の再描画の判定。

import type { Instance, NeedSpec } from "./context.ts";
import { operation } from "./operation.ts";
import { update } from "./update.ts";
import { argValue, valueAt } from "./values.ts";

/** data-stanza-needs の中身を解いたもの。同じ一覧の行はどれも同じ文字列なので、文字列ごとに 1 回だけ解く */
interface Needs { spec: [string, NeedSpec][]; bound: string[]; paths: string[] }
const needsCache = new Map<string, Needs>();
export function needsOf(el: Element): Needs | undefined {
  const text = el.getAttribute("data-stanza-needs");
  if (text === null) return undefined;
  let needs = needsCache.get(text);
  if (!needs) {
    const spec = Object.entries(JSON.parse(text) as Record<string, NeedSpec>);
    needs = {
      spec,
      bound: spec.filter(([, need]) => need.bind !== undefined).map(([name]) => name),
      paths: spec.flatMap(([, need]) => need.bind !== undefined ? [need.bind] : []),
    };
    needsCache.set(text, needs);
  }
  return needs;
}

/** 親から受け取ったバインディングの名前(親が再描画したら、値が変わったときだけ子も再描画する)。 */
function boundNeeds(el: Element): string[] {
  return needsOf(el)?.bound ?? [];
}

/** 子が親のバインディングから受け取る値。浅く比べる。 */
export function inputsOf(child: Instance): unknown[] {
  return boundNeeds(child.root).map(name => child.deps?.[name]);
}

/** 入力が前と変わっていれば再描画する。 */
export function updateIfChanged(child: Instance) {
  const next = inputsOf(child);
  const prev = child.inputs;
  if (prev && prev.length === next.length && prev.every((v, i) => Object.is(v, next[i]))) return;
  child.inputs = next;
  update(child);
}

/**
 * 子のルート要素の data-stanza-needs(JSX の属性を書き出したもの)から、子に渡す props を作る。
 * アクションは呼べる関数、状態は読むだけの値。バインディングは親の現在値を返す。
 */
export function resolveDeps(inst: Instance, el: Element): Record<string, unknown> | undefined {
  const needs = needsOf(el);
  if (!needs) return undefined;
  const deps: Record<string, unknown> = {};
  for (const [name, need] of needs.spec) {
    if (need.action !== undefined || need.need !== undefined || need.store !== undefined || need.context !== undefined) {
      const target = need.action ?? (need.need !== undefined ? `@${need.need}` : need.store !== undefined ? `^${need.store}` : `~${need.context}`);
      const action = operation(inst, target);
      deps[name] = need.arg ? () => action(argValue(inst, el, need.arg!)) : action;
    } else if (need.state !== undefined) {
      deps[name] = inst.states[need.state]!.view;
    } else if (need.bind !== undefined) {
      // 親のバインディング(props)。読むたびに親のいまの値を引く
      Object.defineProperty(deps, name, { enumerable: true, get: () => valueAt(inst, el, need.bind!) });
    } else {
      deps[name] = need.value;
    }
  }
  return Object.freeze(deps);
}
