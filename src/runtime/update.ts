// 描き直し:状態が変わったら、その場で描き直し、描き終えてから subscribe の関数を呼ぶ。

import { DEV } from "../env.ts";
import { flushFocus, flushPending } from "./bind.ts";
import { writeChannel } from "./channel-write.ts";
import type { Instance } from "./context.ts";
import { collectRows, reconcile } from "./each.ts";
import { detectChanges } from "./table.ts";
import { deriveAt, shallowEqual } from "./values.ts";
import { renders, runtimeWrite, userCode } from "./watch.ts";
import { lifecycle, runWhens } from "./when.ts";
import { fail, guard } from "./error.ts";

/**
 * 状態が変わったら、その場で描き直す。描き直しの最中に変わったら、終わってからもう一度描く。
 * 描き終えてから、変わった状態の subscribe の関数を、最後の値で呼ぶ。
 */
export function update(inst: Instance) {
  inst.deriveRound?.clear();   // 状態が変わったので、覚えた派生の値は古い
  if (inst.signal.aborted) return;
  if (inst.rendering) { inst.dirty = true; return; }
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
  flushFocus();
  if (DEV) renders[inst.def.id] = (renders[inst.def.id] ?? 0) + 1;
  // subscribe の関数が状態を変えると、ここに入れ子で戻ってくる。変え続けるなら、スタックが溢れる前に知らせる
  if (++notifying > 100) { notifying = 0; inst.deriveRound = undefined; throw new Error(`${inst.def.id}: subscribe の中で状態が変わり続けています`); }
  try {
    for (const state of inst.states) if (state.changed) state.notify();
    // 購読された派生の値は、浅く比べて変わったときだけ知らせる
    inst.derived.forEach((cell, index) => {
      if (!cell.listeners.size) return;
      let next: object;
      try { next = deriveAt(inst, index); } catch (error) { fail(inst.def.id, "render", error); return; }
      if (cell.last && shallowEqual(cell.last, next)) return;
      cell.last = next;
      for (const listener of [...cell.listeners]) guard(inst.def.id, "subscribe", () => userCode(() => listener(next)));
    });
  } finally {
    if (notifying > 0) notifying--;
    inst.deriveRound = undefined;
  }
}

/** 知らせ(subscribe の関数の呼び出し)の入れ子の深さ。 */
let notifying = 0;

function render(inst: Instance) {
  inst.deriveRound = new Map();
  detectChanges(inst);
  collectRows(inst);
  runWhens(inst);
  reconcile(inst);
  for (;;) {
    runWhens(inst);
    // 子を起動した先(connect)で、この単位が止まることがある。止まったら、外したチャネルの値を書き戻さず、続きも描かない
    if (inst.signal.aborted) return;
    for (const write of inst.def.writes) writeChannel(inst, write);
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
