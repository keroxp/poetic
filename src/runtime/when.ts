// 条件:present={バインディング}(要素)と、present を付けた子のスタンザを、クローンして挿入・削除する。

import { parsePath } from "../define.ts";
import { type Instance, instances } from "./context.ts";
import { findRow, rowsOf, stopInside } from "./each.ts";
import { placementOwner } from "./ownership.ts";
import { type Rec, dropUnit, ensureUnit, registerSubtree, trackChild } from "./table.ts";
import { valueAt } from "./values.ts";
import { failed, startChild } from "./start.ts";

// ---- レコードの更新 ----

/**
 * present={バインディング}:条件を見て、要素をクローンして挿入・削除する。配置した要素の中に固定で配置したスタンザは、ここで動かす
 * (一覧の行は、続く reconcile が作る)。配置した要素の中の条件も、続けて見る。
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
      for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まったレコードと残りは、次の再描画でやり直す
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
    ensureUnit(inst, el);
    registerSubtree(inst, el);
    if (inst.table.selects.size) {
      for (const sel of inst.table.selects) if (!sel.dead && sel.el.contains(el)) inst.table.pending.bind.add(sel);
    }
    for (const childEl of [el, ...el.querySelectorAll("[data-stanza]")]) {
      if (inst.signal.aborted) return;   // 配置した子の connect がインスタンスを止めた。続きは配置しない
      if (!childEl.hasAttribute("data-stanza") || placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key")) continue;
      const child = startChild(inst, childEl);
      if (!child) continue;
      inst.children.set(childEl, child);
      trackChild(inst, childEl);
    }
  } else if (!want && shown) {
    stopInside(inst, shown);
    dropUnit(inst, shown);
    shown.remove();
  }
}

/** 行の項目を引く条件が、項目のなくなった行の中にあるか。 */
function inGoneRow(inst: Instance, el: Element, path: string): boolean {
  const source = parsePath(path).source;
  if (!source.startsWith("r")) return false;
  const at = findRow(inst, el, Number(source.slice(1)));
  return at !== undefined && !rowsOf(inst, at.site)?.has(at.key);
}

/**
 * present の条件を見て、子のスタンザを DOM ごと挿入・削除する。
 * 配置した子のスロットに自分が渡した子要素(children)があれば、その中のスタンザと条件もここで動かす。挿入したら true を返す(子要素のバインディングを再描画する)。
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
    if (inst.signal.aborted) return false;   // 配置した子の connect がインスタンスを止めた
    if (rec.dead) continue;
    const template = rec.el as HTMLTemplateElement;
    const id = template.content.firstElementChild!.getAttribute("data-stanza")!;
    const next = template.nextElementSibling;
    // 配置した子(初期化に失敗して動いていない子も、配置したものに数える)
    const current = next?.getAttribute("data-stanza") === id && (instances.has(next!) || failed.has(next!)) ? next : undefined;
    const want = Boolean(valueAt(inst, template, rec.path, rec));
    if (want && !current) {
      const el = template.content.firstElementChild!.cloneNode(true) as Element;
      template.after(el);
      ensureUnit(inst, el);
      registerSubtree(inst, el);
      const child = startChild(inst, el);
      if (child) {
        inst.children.set(el, child);
        trackChild(inst, el);
        // スロットの子要素にある、自分が配置したスタンザと条件
        for (const childEl of el.querySelectorAll("[data-stanza]")) {
          if (inst.signal.aborted) return false;
          if (placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key") || inst.children.has(childEl)) continue;
          const inner = startChild(inst, childEl);
          if (!inner) continue;
          inst.children.set(childEl, inner);
          trackChild(inst, childEl);
        }
      }
      placed = true;
    } else if (!want && current) {
      stopInside(inst, next!);   // スロットの子要素に自分が配置したスタンザ
      dropUnit(inst, next!);
      next!.remove();
    }
  }
  } catch (error) {
    for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まったレコードと残りは、次の再描画でやり直す
    throw error;
  }
  return placed;
}
