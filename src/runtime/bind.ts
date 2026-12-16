// data-bind の記録を DOM に書く(テキストと属性)。

import { attrText, styleVarText } from "../attr.ts";
import { applyTest, dig } from "../define.ts";
import { rowsOf } from "./each.ts";
import type { Instance } from "./context.ts";
import { updateIfChanged } from "./deps.ts";
import { type Rec, UNWRITTEN, rememberRow } from "./table.ts";
import { valueAt } from "./values.ts";

/** bind の記録を当て直す:束縛の値を DOM に書く。 */
function evalBind(inst: Instance, rec: Rec) {
  if (rec.group) { evalGroup(inst, rec); return; }
  const value = valueAt(inst, rec.el, rec.path, rec);
  rememberRow(inst, rec);
  write(rec.el, rec.name, value);
}

/** 行の記録を当て直す:行の項目から束縛を順に読み、前に書いた値と違うものだけを書く。 */
function evalGroup(inst: Instance, rec: Rec) {
  const at = rec.at!;
  const item = rowsOf(inst, at.site)?.get(at.key);
  if (!item) throw new Error(`${inst.def.id}: 行の項目が見つかりません(${rec.path})`);
  for (const bind of rec.group!) {
    const value = applyTest(bind.parsed, dig(item, bind.parsed.key));
    if (bind.last !== UNWRITTEN && Object.is(value, bind.last)) continue;
    write(bind.el, bind.name, value);
    bind.last = value;
  }
}

function write(el: Element, name: string, value: unknown) {
  if (name === "#text") {
    const text = value === undefined || value === null ? "" : String(value);
    if (el.textContent !== text) el.textContent = text;
    return;
  }
  if (name.startsWith("style:")) {   // style={{ "--x": … }}:要素のカスタムプロパティ(変わったときだけ書く。null と undefined は外す)
    const prop = name.slice(6), style = (el as HTMLElement).style;
    const text = styleVarText(prop, value);
    if (text === null) { if (style.getPropertyValue(prop) !== "") style.removeProperty(prop); }
    else if (style.getPropertyValue(prop) !== text) style.setProperty(prop, text);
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
