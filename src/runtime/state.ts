// 状態(defineState)の実体。set するとその場で描き直し、描き終えてから subscribe の関数を呼ぶ。

import type { StateView } from "../define.ts";
import type { StateCell } from "./context.ts";
import { userCode } from "./watch.ts";
import { guard } from "./error.ts";

/** 状態。set するとその場で描き直し(update)、描き終えてから subscribe の関数を呼ぶ。 */
export function createState<S extends object>(owner: string, initial: S, onChange: () => void): StateCell<S> {
  let value = structuredClone(initial);
  const listeners = new Set<(state: S) => void>();
  const cell: StateCell<S> = {
    changed: false,
    view: undefined as unknown as StateView<S>,
    get: () => value,
    set(next: S) {
      if (Object.is(next, value)) return;
      value = next;
      cell.changed = true;
      onChange();
    },
    subscribe(listener: (state: S) => void, options?: { signal?: AbortSignal }) {
      const signal = options?.signal;
      if (signal?.aborted) return () => {};
      listeners.add(listener);
      const off = () => {
        signal?.removeEventListener("abort", off);
        listeners.delete(listener);
      };
      signal?.addEventListener("abort", off, { once: true });
      return off;
    },
    notify() {
      cell.changed = false;
      // 1 つが投げても、残りの知らせる先(ストアを読むほかのスタンザを含む)には届ける
      for (const listener of [...listeners]) {
        if (listeners.has(listener)) guard(owner, "subscribe", () => userCode(() => listener(value)));
      }
    },
  };
  cell.view = Object.freeze({ get: cell.get, subscribe: cell.subscribe });
  return cell;
}
