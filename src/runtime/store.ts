// 文書に提供されたストア(契約 → 実体)の表。ストアごとに 1 つ。

import type { StoreContract } from "../define.ts";
import type { StoreEntry } from "./context.ts";

/** 文書に提供されたストア(契約 → 実体)。ストアごとに 1 つ */
export const provided = new Map<StoreContract, StoreEntry>();

export function provide(store: StoreContract, entry: StoreEntry, signal: AbortSignal) {
  const current = provided.get(store);
  if (current) throw new Error(`ストア ${store.name} はもう提供されています(${current.by})。ストアは文書に 1 つです`);
  provided.set(store, entry);
  // 提供はフォリオの stop で終わる。読んでいるスタンザもフォリオに属するので、同じ stop で止まっている
  signal.addEventListener("abort", () => {
    if (provided.get(store) === entry) provided.delete(store);
  }, { once: true });
}
