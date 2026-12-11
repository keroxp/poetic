// 状態は同期で更新し、チャネル、DOM、公開の購読通知を順に処理する。

import { flushFocus } from "./bind.ts";
import type { Instance } from "./context.ts";
import { fail } from "./error.ts";

const channels = new Set<() => void>();
const renders = new Map<Instance, (inst: Instance) => void>();
const notifications = new Map<object, () => (() => void) | undefined>();
let depth = 0;
let flushing = false;

/** 同期処理をまとめる。最も外側の batch から戻るまでに描画と通知を終える。 */
export function batch<T>(fn: () => T): T {
  depth++;
  try { return fn(); }
  finally {
    depth--;
    flushIfReady();
  }
}

export function queueChannel(write: () => void) {
  channels.add(write);
  flushIfReady();
}

export function queueRender(inst: Instance, render: (inst: Instance) => void) {
  renders.set(inst, render);
  flushIfReady();
}

/** 同じ通知元は一度だけ準備し、すべての値を確定してから購読者を呼ぶ。 */
export function queueNotification(source: object, prepare: () => (() => void) | undefined) {
  notifications.set(source, prepare);
  flushIfReady();
}

function renderPending(inst: Instance) {
  if (!renders.has(inst)) return;
  // ストアから先に子が積まれても、親の描画で props が揃ってから子を描く。
  for (let parent = inst.parent; parent; parent = parent.parent) {
    if (renders.has(parent)) renderPending(parent);
  }
  const render = renders.get(inst);
  renders.delete(inst);
  render?.(inst);
}

function flushIfReady() {
  if (depth || flushing) return;
  flushing = true;
  try {
    for (let round = 0; round < 100; round++) {
      for (const write of [...channels]) {
        channels.delete(write);
        write();
      }
      for (const inst of [...renders.keys()]) renderPending(inst);
      flushFocus();

      // 描画中に生まれた更新を先に終え、購読者には DOM が揃ってから知らせる。
      if (channels.size || renders.size) continue;
      if (!notifications.size) return;
      const prepare = [...notifications.values()];
      notifications.clear();
      for (const notify of prepare.map(read => read())) notify?.();
      if (!channels.size && !renders.size && !notifications.size) return;
    }
    fail("root", "subscribe", new Error("バッチの処理中に状態が変わり続けています"));
  } finally {
    channels.clear();
    renders.clear();
    notifications.clear();
    flushing = false;
  }
}
