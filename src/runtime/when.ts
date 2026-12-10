// 条件:present={束縛}(要素)と条件 &&(子のスタンザ)で、複製して置く・外す。

import { parsePath } from "../define.ts";
import { type Instance, instances } from "./context.ts";
import { resolveDeps } from "./deps.ts";
import { stopInside } from "./each.ts";
import { adoptPlaced, forgetPlaced, placementOwner } from "./ownership.ts";
import { defById, start } from "./start.ts";
import { type Rec, dropUnit, ensureUnit, registerSubtree, trackChild } from "./table.ts";
import { valueAt } from "./values.ts";

// ---- 記録の当て直し ----

/**
 * present={束縛}:条件を見て、要素を複製して置く・外す。置いた要素の中に固定で置いたスタンザは、ここで動かす
 * (一覧の行は、続く reconcile が作る)。置いた要素の中の条件も、続けて見る。
 */
export function runWhens(inst: Instance) {
  const set = inst.table.pending.when;
  const deferred: Rec[] = [];
  while (set.size) {
    const batch = [...set];
    set.clear();
    let at = 0;
    try {
      for (; at < batch.length; at++) {
        const rec = batch[at]!;
        if (rec.dead) continue;
        if (inGoneRow(inst, rec.el, rec.path)) { deferred.push(rec); continue; }   // なくなった行は、続く reconcile が外す
        evalWhen(inst, rec);
        if (inst.signal.aborted) return;
      }
    } catch (error) {
      for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まった記録と残りは、次の描き直しでやり直す
      for (const rec of deferred) set.add(rec);
      throw error;
    }
  }
  for (const rec of deferred) set.add(rec);
}

function evalWhen(inst: Instance, rec: Rec) {
  const template = rec.el as HTMLTemplateElement;
  const next = template.nextElementSibling;
  const shown = next?.hasAttribute("data-when-shown") ? next : null;
  const want = Boolean(valueAt(inst, template, rec.path, rec));
  if (want && !shown) {
    const el = template.content.firstElementChild!.cloneNode(true) as Element;
    template.after(el);
    adoptPlaced(template, el);
    ensureUnit(inst, el);
    registerSubtree(inst, el);
    for (const childEl of [el, ...el.querySelectorAll("[data-stanza]")]) {
      if (inst.signal.aborted) return;   // 置いた子の connect が単位を止めた。続きは置かない
      if (!childEl.hasAttribute("data-stanza") || placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key")) continue;
      const childDef = defById(childEl.getAttribute("data-stanza")!);
      inst.children.set(childEl, start(childDef, childEl, inst.signal, resolveDeps(inst, childEl)));
      trackChild(inst, childEl);
    }
  } else if (!want && shown) {
    stopInside(inst, shown);
    dropUnit(inst, shown);
    shown.remove();
    forgetPlaced(shown);
  }
}

/** 行の項目を引く条件が、項目のなくなった行の中にあるか。 */
function inGoneRow(inst: Instance, el: Element, path: string): boolean {
  const source = parsePath(path).source;
  if (!source.startsWith("r")) return false;
  const key = el.closest("[data-key]")?.getAttribute("data-key");
  return key != null && !inst.rows[Number(source.slice(1))]?.has(key);
}

/**
 * 条件(&&)を見て、子のスタンザを DOM ごと置く・外す。
 * 置いた子の差し込み口に自分の中身(children)があれば、その中のスタンザと条件もここで動かす。置いたら true を返す(中身の束縛を描き直す)。
 */
export function lifecycle(inst: Instance): boolean {
  let placed = false;
  const set = inst.table.pending["stanza-when"];
  const batch = [...set];
  set.clear();
  let at = 0;
  try {
  for (; at < batch.length; at++) {
    const rec = batch[at]!;
    if (inst.signal.aborted) return false;   // 置いた子の connect が単位を止めた
    if (rec.dead) continue;
    const template = rec.el as HTMLTemplateElement;
    const id = template.content.firstElementChild!.getAttribute("data-stanza")!;
    const next = template.nextElementSibling;
    const current = next?.getAttribute("data-stanza") === id ? instances.get(next!) : undefined;
    const want = Boolean(valueAt(inst, template, rec.path, rec));
    const childDef = defById(id);
    if (want && !current) {
      const el = template.content.firstElementChild!.cloneNode(true) as Element;
      template.after(el);
      adoptPlaced(template, el);
      ensureUnit(inst, el);
      registerSubtree(inst, el);
      inst.children.set(el, start(childDef, el, inst.signal, resolveDeps(inst, el)));
      trackChild(inst, el);
      // 差し込み口の中身にある、自分が置いたスタンザと条件
      for (const childEl of el.querySelectorAll("[data-stanza]")) {
        if (inst.signal.aborted) return false;
        if (placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key") || inst.children.has(childEl)) continue;
        inst.children.set(childEl, start(defById(childEl.getAttribute("data-stanza")!), childEl, inst.signal, resolveDeps(inst, childEl)));
        trackChild(inst, childEl);
      }
      placed = true;
    } else if (!want && current) {
      stopInside(inst, next!);   // 差し込み口の中身に自分が置いたスタンザ
      dropUnit(inst, next!);
      next!.remove();
      forgetPlaced(next!);
    }
  }
  } catch (error) {
    for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まった記録と残りは、次の描き直しでやり直す
    throw error;
  }
  return placed;
}
