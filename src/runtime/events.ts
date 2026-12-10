// data-on の操作を、document に付けた 1 つのリスナーで配る(イベントの委譲)。

import { app, instances } from "./context.ts";
import { operation } from "./operation.ts";
import { ownerElement } from "./ownership.ts";
import { argValue } from "./values.ts";
import { guard } from "./error.ts";

/** data-on の操作を、document に付けた 1 つのリスナーで配る。イベントの種類ごとに 1 回だけ付ける */
const listening = new Set<string>();

/** source(とその中のテンプレート)にある data-on のイベントの種類に、まだなら委譲のリスナーを付ける */
export function listenFor(source: Document | DocumentFragment | Element) {
  const types = new Set<string>();
  const scan = (from: Document | DocumentFragment | Element) => {
    const all = from instanceof Element && from.hasAttribute("data-on") ? [from, ...from.querySelectorAll("[data-on]")] : [...from.querySelectorAll("[data-on]")];
    for (const el of all) {
      for (const entry of el.getAttribute("data-on")!.split(" ")) types.add(entry.split(":")[0]!);
    }
    for (const template of from.querySelectorAll("template")) scan((template as HTMLTemplateElement).content);
  };
  scan(source);
  for (const type of types) {
    if (listening.has(type)) continue;
    listening.add(type);
    // 泡立たないイベント(focus、blur、mouseenter など)は、document まで上がってこないので捕獲で受ける
    const capture = NON_BUBBLING.has(type);
    document.addEventListener(type, event => {
      // Text ノードは親の要素から辿る。document や window(ページ本体の scroll など)は照合しない
      const target = event.target;
      for (let el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null; el; el = el.parentElement) {
        const entry = el.getAttribute("data-on")?.split(" ").find(e => e.startsWith(type + ":"));
        if (!entry) continue;
        const owner = ownerElement(el);
        const inst = owner && instances.get(owner);
        if (!inst) return;
        const spec = entry.slice(type.length + 1);
        const at = spec.indexOf("=");   // 引数の束縛の場所にも "=" が入りうる(is(…))ので、最初の "=" で分ける
        const [name, arg] = at < 0 ? [spec, undefined] : [spec.slice(0, at), spec.slice(at + 1)];
        // 操作(アクションの関数、依存の関数、ストアのアクション)が投げても、ブラウザのイベントの配送には返さない
        guard(inst.def.id, "event", () => {
          const action = operation(inst, name);
          if (arg) action(argValue(inst, el, arg));
          else action();
        });
        return;
      }
    }, { signal: app.signal, capture });
  }
}

const NON_BUBBLING = new Set(["focus", "blur", "mouseenter", "mouseleave", "pointerenter", "pointerleave", "load", "error", "scroll", "toggle", "invalid"]);
