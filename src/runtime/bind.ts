// data-bind のレコードを DOM に書く(テキストと属性)。

import { FIXED_VALUE_TYPES } from "../dom-names.ts";
import { attrText, styleVarText } from "../attr.ts";
import { applyTest, applyTransform, dig } from "../define.ts";
import { rowsOf } from "./each.ts";
import type { Instance } from "./context.ts";
import { updateIfChanged } from "./deps.ts";
import { type Rec, UNWRITTEN, rememberRow } from "./table.ts";
import { valueAt } from "./values.ts";

/** bind のレコードを更新する:バインディングの値を DOM に書く。 */
function evalBind(inst: Instance, rec: Rec) {
  if (rec.group) { evalGroup(inst, rec); return; }
  const value = valueAt(inst, rec.el, rec.path, rec);
  rememberRow(inst, rec);
  write(rec.el, rec.name, value);
}

/** 行グループを更新する:行の項目からバインディングを順に読み、前に書いた値と違うものだけを書く。 */
function evalGroup(inst: Instance, rec: Rec) {
  const at = rec.at!;
  const item = rowsOf(inst, at.site)?.get(at.key);
  if (!item) throw new Error(`${inst.def.id}: 行の項目が見つかりません(${rec.path})`);
  for (const bind of rec.group!) {
    const value = applyTransform(inst.def, bind.parsed, applyTest(bind.parsed, dig(item, bind.parsed.key)));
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
  if (name === "#value") {
    const text = value === undefined || value === null ? "" : String(value);
    if ((el as HTMLTextAreaElement).value !== text) (el as HTMLTextAreaElement).value = text;
    return;
  }
  if (name === "value" && el.localName === "select") {
    const text = value === undefined || value === null ? "" : String(value);
    if ((el as HTMLSelectElement).value !== text) (el as HTMLSelectElement).value = text;
    return;
  }
  if (name === "value" && el.localName === "input") {
    const type = (el.getAttribute("type") ?? "").toLowerCase();
    if (type === "file") {
      const text = value === undefined || value === null ? "" : String(value);
      if (text !== "") throw new Error('<input type="file"> の value には空文字("")以外をバインドできません');
      if ((el as HTMLInputElement).value !== "") (el as HTMLInputElement).value = "";
      return;
    }
    if (!FIXED_VALUE_TYPES.has(type)) {
      const text = value === undefined || value === null ? "" : String(value);
      if ((el as HTMLInputElement).value !== text) (el as HTMLInputElement).value = text;
      return;
    }
  }
  if (name === "checked" && el.localName === "input") {
    const on = Boolean(value);
    if ((el as HTMLInputElement).checked !== on) (el as HTMLInputElement).checked = on;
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

/** 溜まったレコードを更新する。更新の途中で増えたレコードも、続けて更新する。select の value は option の更新後に揃える。 */
export function flushPending(inst: Instance, kind: "bind" | "child") {
  const set = inst.table.pending[kind];
  if (kind === "child") {
    while (set.size) {
      const batch = [...set];
      set.clear();
      let at = 0;
      try {
        for (; at < batch.length; at++) {
          const rec = batch[at]!;
          if (rec.dead) continue;
          const child = inst.children.get(rec.el) ?? inst.attached.get(rec.el);
          if (child) updateIfChanged(child);
          if (inst.signal.aborted) return;
        }
      } catch (error) {
        for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まったレコードと残りは、次の再描画でやり直す
        throw error;
      }
    }
    return;
  }
  const deferredSelects = new Set<Rec>();
  while (set.size || deferredSelects.size) {
    let batch: Rec[];
    let isSelectPass = false;
    if (set.size) {
      batch = [...set];
      set.clear();
    } else {
      batch = [...deferredSelects];
      deferredSelects.clear();
      isSelectPass = true;
    }
    let at = 0;
    try {
      for (; at < batch.length; at++) {
        const rec = batch[at]!;
        if (rec.dead) continue;
        if (!isSelectPass && rec.el.localName === "select" && rec.name === "value") {
          deferredSelects.add(rec);
          continue;
        }
        evalBind(inst, rec);
        if (!isSelectPass && inst.table.selects.size) {
          for (const sel of inst.table.selects) if (!sel.dead && sel !== rec && sel.el.contains(rec.el)) deferredSelects.add(sel);
        }
        if (inst.signal.aborted) return;
      }
    } catch (error) {
      for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まったレコードと残りは、次の再描画でやり直す
      for (const sel of deferredSelects) set.add(sel);
      throw error;
    }
  }
}
