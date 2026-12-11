// 状態(defineState)の実体。set するとその場で描き直し、描き終えてから subscribe の関数を呼ぶ。

import type { StateView } from "../define.ts";
import { batch } from "./batch.ts";
import type { StateCell } from "./context.ts";
import { registerLiveObserver } from "./live.ts";
import { userCode } from "./watch.ts";
import { guard } from "./error.ts";

/** 状態。set するとその場で描き直し(update)、描き終えてから subscribe の関数を呼ぶ。 */
export function createState<S extends object>(owner: string, initial: S, onChange: () => void, ownerSignal?: AbortSignal): StateCell<S> {
  let value = structuredClone(initial);
  const listeners = new Set<(state: S) => void>();
  const observers = new Set<() => void>();
  const invalidate = () => {
    onChange();
    for (const observer of observers) observer();
  };
  const cell: StateCell<S> = {
    changed: false,
    view: undefined as unknown as StateView<S>,
    get: () => value,
    set(next: S) {
      if (Object.is(next, value)) return;
      value = next;
      cell.changed = true;
      if (observers.size) batch(invalidate);
      else onChange();
    },
    subscribe: (listener, options) => subscribeTo(listeners, listener, options),
    observe(listener, options) {
      const signal = ownerSignal && options?.signal
        ? AbortSignal.any([ownerSignal, options.signal])
        : ownerSignal ?? options?.signal;
      return subscribeTo(observers, listener, { signal });
    },
    prepareNotification() {
      if (!cell.changed) return;
      cell.changed = false;
      if (!listeners.size) return;
      const snapshot = value;
      const pending = [...listeners];
      return () => {
        for (const listener of pending) {
          if (listeners.has(listener)) guard(owner, "subscribe", () => userCode(() => listener(snapshot)));
        }
      };
    },
  };
  cell.view = registerLiveObserver(Object.freeze({ get: cell.get, subscribe: cell.subscribe }), cell.observe);
  return cell;
}

/** 公開通知と内部の変更検知で共通の購読解除。 */
export function subscribeTo<T>(listeners: Set<T>, listener: T, options?: { signal?: AbortSignal }): () => void {
  const signal = options?.signal;
  if (signal?.aborted) return () => {};
  listeners.add(listener);
  const off = () => {
    signal?.removeEventListener("abort", off);
    listeners.delete(listener);
  };
  signal?.addEventListener("abort", off, { once: true });
  return off;
}
