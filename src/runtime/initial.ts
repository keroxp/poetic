// defineInitial の初期値を、要素を配置したときに 1 回だけフォームコントロールに入れる(W18)。
// バインディングと違い、表にもインデックスにも載らない。後からソースが変わっても書き直さない(ユーザーが触ったフォームコントロールの値を上書きしない)。

import type { FormValue } from "../define.ts";
import type { Instance } from "./context.ts";
import { sourceAt } from "./values.ts";
import { type RowAt, itemByKey, rowItem, rowsOf } from "./each.ts";
import { runtimeWrite } from "./watch.ts";

/** 初期値を、いまのソースから計算する。行ごとの初期値は、要素 el のある行のいまの項目から(at はその行が分かっていれば)。 */
export function initialValue(inst: Instance, index: number, el?: Element, at?: RowAt): FormValue {
  const initial = inst.def.initials[index]!;
  if (initial.row === undefined) return initial.fn(sourceAt(inst, initial.state!));
  const item = at?.site.index === initial.row ? rowsOf(inst, at.site)?.get(at.key) : el && rowItem(inst, el, initial.row);
  if (item === undefined) throw new Error(`${inst.def.id}: 行の項目が見つかりません(defineInitial)`);
  return initial.fn(item);
}

/** use(init).get(key):キー(行の中の一覧は外側からのキーの列)の項目から計算した初期値。項目がなければ undefined */
export function rowInitialValue(inst: Instance, index: number, key: string | readonly string[]): FormValue | undefined {
  const initial = inst.def.initials[index]!;
  const item = itemByKey(inst, initial.row!, key);
  return item === undefined ? undefined : initial.fn(item);
}

/** data-init の初期値を入れる。registerSubtree が、要素を表に足すときに呼ぶ。 */
export function applyInitials(inst: Instance, el: Element, at?: RowAt) {
  const text = el.getAttribute("data-init");
  if (text === null) return;
  const entries = text.split(" ").map(entry => {
    const separator = entry.indexOf(":");
    const index = Number(entry.slice(separator + 1));
    return { name: entry.slice(0, separator), value: initialValue(inst, index, el, at) };
  });
  runtimeWrite(() => { for (const { name, value } of entries) write(el, name, value); });
}

function write(el: Element, name: string, value: FormValue) {
  if (name === "#value") {
    // <textarea>:中身(defaultValue)と、いまの値の両方
    const text = value === null || value === undefined ? "" : String(value);
    el.textContent = text;
    (el as HTMLTextAreaElement).value = text;
    return;
  }
  if (name === "value") {
    if (value === null || value === undefined) el.removeAttribute("value");
    else el.setAttribute("value", String(value));
    (el as HTMLInputElement).value = value === null || value === undefined ? "" : String(value);
    return;
  }
  // checked / selected:属性(初期値)と、いまの値の両方
  const on = Boolean(value);
  el.toggleAttribute(name, on);
  if (name === "checked") (el as HTMLInputElement).checked = on;
  else (el as HTMLOptionElement).selected = on;
}
