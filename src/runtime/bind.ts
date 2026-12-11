// data-bind の記録を DOM に書く(テキスト、属性、focus)。

import { attrText } from "../attr.ts";
import type { Instance } from "./context.ts";
import { updateIfChanged } from "./deps.ts";
import { guard } from "./error.ts";
import { type Rec, rememberRow } from "./table.ts";
import { valueAt } from "./values.ts";

/** 描き直したら、focus の束縛が true になった要素へフォーカスを移す(描き終えてから)。 */
const pendingFocus: { inst: Instance; el: Element }[] = [];

export function flushFocus() {
  for (const { inst, el } of pendingFocus.splice(0)) {
    if (inst.signal.aborted) continue;
    guard(inst.def.id, "render", () => {
      if (el.isConnected && !el.contains(document.activeElement)) (el as HTMLElement).focus();
    });
  }
}

/** bind の記録を当て直す:束縛の値を DOM に書く。 */
function evalBind(inst: Instance, rec: Rec) {
  const { el, name } = rec;
  const value = valueAt(inst, el, rec.path, rec);
  rememberRow(inst, rec);
  if (name === "#text") {
    const text = value === undefined || value === null ? "" : String(value);
    if (el.textContent !== text) el.textContent = text;
    return;
  }
  if (name === "focus") {
    // false から true になったときだけ動かす。最初の描画にある要素は動かさない(新しく複製した行は動かす)
    const want = Boolean(value);
    const before = focused.get(el) ?? (inst.mounted ? false : want);
    focused.set(el, want);
    if (want && !before) pendingFocus.push({ inst, el });
    return;
  }
  const text = attrText(el.localName, name, value);
  if (el.namespaceURI === "http://www.w3.org/2000/svg" && name.toLowerCase() === "xlink:href") {
    const namespace = "http://www.w3.org/1999/xlink";
    if (text === null) el.removeAttributeNS(namespace, "href");
    else if (el.getAttributeNS(namespace, "href") !== text) el.setAttributeNS(namespace, "xlink:href", text);
    return;
  }
  if (text === null) { if (el.hasAttribute(name)) el.removeAttribute(name); }
  else if (el.getAttribute(name) !== text) el.setAttribute(name, text);
}

/** 溜まった記録を当て直す。当て直しの途中で増えた記録も、続けて当て直す。 */
export function flushPending(inst: Instance, kind: "bind" | "child") {
  const set = inst.table.pending[kind];
  while (set.size) {
    const batch = [...set];
    set.clear();
    let at = 0;
    try {
      for (; at < batch.length; at++) {
        const rec = batch[at]!;
        if (rec.dead) continue;
        if (kind === "bind") evalBind(inst, rec);
        else {
          const child = inst.children.get(rec.el) ?? inst.attached.get(rec.el);
          if (child) updateIfChanged(child);
        }
        if (inst.signal.aborted) return;
      }
    } catch (error) {
      for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まった記録と残りは、次の描き直しでやり直す
      throw error;
    }
  }
}

/** focus の束縛の、前の値。 */
const focused = new WeakMap<Element, boolean>();
