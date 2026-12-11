// 状態の変化を描き直しの列に積み、購読者には描画後の値を知らせる。

import { DEV } from "../env.ts";
import { batch, queueNotification, queueRender } from "./batch.ts";
import { flushPending } from "./bind.ts";
import type { Instance } from "./context.ts";
import { collectRows, reconcile } from "./each.ts";
import { detectChanges } from "./table.ts";
import { deriveAt, shallowEqual } from "./values.ts";
import { renders, runtimeWrite, userCode } from "./watch.ts";
import { lifecycle, runWhens } from "./when.ts";
import { fail, guard } from "./error.ts";

/** 初回の描画は、connect が DOM を使う前に済ませる。 */
export function renderInitial(inst: Instance) {
  batch(() => paint(inst));
}

/** すでに置かれたスタンザの描き直しを予約する。 */
export function update(inst: Instance) {
  inst.deriveRound?.clear();
  if (inst.signal.aborted) return;
  if (inst.rendering) { inst.dirty = true; return; }
  if (inst.mounted) queueRender(inst, paint);
}

function paint(inst: Instance) {
  if (inst.signal.aborted) return;
  inst.rendering = true;
  try {
    let rounds = 0;
    do {
      if (++rounds > 100) throw new Error(`${inst.def.id}: 描き直しの中で状態が変わり続けています`);
      inst.dirty = false;
      runtimeWrite(() => render(inst));
    } while (inst.dirty);
  } catch (error) {
    inst.deriveRound = undefined;
    // 最初の描画(起動の中)は呼び出し元に投げる。起動した後は、このスタンザで閉じ込める:
    // 描きかけの DOM はそのまま、止まった記録は次の描き直しでやり直し、変わった状態の知らせは続けて配る
    if (!inst.mounted) throw error;
    fail(inst.def.id, "render", error);
  } finally {
    inst.rendering = false;
  }
  if (DEV) renders[inst.def.id] = (renders[inst.def.id] ?? 0) + 1;
  if (inst.signal.aborted) return;
  inst.derived.forEach((cell, index) => {
    const observed = cell.observed;
    if (!observed?.listeners.size) return;
    let next: object;
    try { next = deriveAt(inst, index); }
    catch (error) {
      if (!cell.listeners.size) fail(inst.def.id, "render", error);
      return;
    }
    if (shallowEqual(observed.value, next)) return;
    observed.value = next;
    for (const listener of observed.listeners) listener();
  });
  queueNotification(inst, () => prepareNotifications(inst));
}

function prepareNotifications(inst: Instance): (() => void) | undefined {
  try {
    if (inst.signal.aborted) return;
    const notifications: (() => void)[] = [];
    for (const state of inst.states) {
      const notify = state.prepareNotification();
      if (notify) notifications.push(notify);
    }
    inst.derived.forEach((cell, index) => {
      if (!cell.listeners.size) return;
      let next: object;
      try { next = deriveAt(inst, index); }
      catch (error) {
        notifications.push(() => fail(inst.def.id, "render", error));
        return;
      }
      if (cell.last && shallowEqual(cell.last, next)) return;
      cell.last = next;
      const listeners = [...cell.listeners];
      notifications.push(() => {
        for (const listener of listeners) {
          if (!inst.signal.aborted && cell.listeners.has(listener)) {
            guard(inst.def.id, "subscribe", () => userCode(() => listener(next)));
          }
        }
      });
    });
    if (notifications.length) return () => {
      for (const notify of notifications) {
        if (inst.signal.aborted) break;
        notify();
      }
    };
  } finally {
    inst.deriveRound = undefined;
  }
}

function render(inst: Instance) {
  inst.deriveRound = new Map();
  detectChanges(inst);
  collectRows(inst);
  runWhens(inst);
  reconcile(inst);
  for (;;) {
    runWhens(inst);
    // 子を起動した先(connect)で、この単位が止まることがある。止まったら続きは描かない
    if (inst.signal.aborted) return;
    flushPending(inst, "bind");
    if (inst.signal.aborted) return;
    // 差し込み口の中身を置いたら、その束縛と一覧も描く
    if (!lifecycle(inst)) break;
    if (inst.signal.aborted) return;
    reconcile(inst);
  }
  // 親の束縛を受け取っている子は、その値が変わったときだけ描き直す(一覧の行の子も、ここで描き直す)
  flushPending(inst, "child");
}
