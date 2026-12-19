// 明示的セレクタ購読。監視対象のソースとセレクタを明示し、前回値と比べて変わったときだけ effect を呼ぶ。
// 暗黙の自動依存追跡は行わない。

import { isLive, type LiveValue } from "../define.ts";
import { adoptSubscribe } from "./live.ts";

export interface WatchOptions<T> {
  /** 購読を止める signal(connect の signal など)。すでに中断されていれば何もせず解除関数を返す */
  signal?: AbortSignal;
  /** true なら登録時に現在値で 1 回 effect を呼ぶ(prev は undefined) */
  immediate?: boolean;
  /** 前回値との比較関数。既定は Object.is */
  equals?: (prev: T, next: T) => boolean;
}

/**
 * source の状態から select で選んだ値が変わったときだけ effect を呼ぶ。
 * immediate: true なら登録時にも現在値(prev は undefined)で 1 回呼ぶ。
 * 戻り値の関数か options.signal の中断で購読を外す。
 */
export function watch<S, T>(
  source: LiveValue<S>,
  select: (state: S) => T,
  effect: (next: T, prev: T | undefined) => void,
  options: WatchOptions<T> & { immediate: true },
): () => void;
export function watch<S, T>(
  source: LiveValue<S>,
  select: (state: S) => T,
  effect: (next: T, prev: T) => void,
  options?: WatchOptions<T> & { immediate?: false },
): () => void;
export function watch<S, T>(
  source: LiveValue<S>,
  select: (state: S) => T,
  effect: (next: T, prev: T | undefined) => void,
  options?: WatchOptions<T>,
): () => void;
export function watch<S, T>(
  source: LiveValue<S>,
  select: (state: S) => T,
  effect: (next: T, prev: T | undefined) => void,
  options: WatchOptions<T> = {},
): () => void {
  if (!isLive(source)) throw new TypeError("watch の第 1 引数には get と subscribe を持つ値(use(state)、use(store)、ストアなど)を渡します");
  if (typeof select !== "function") throw new TypeError("watch の第 2 引数には監視する値を選ぶ関数を渡します");
  if (typeof effect !== "function") throw new TypeError("watch の第 3 引数には変化時に呼ぶ関数を渡します");
  if (options.equals !== undefined && typeof options.equals !== "function") throw new TypeError("watch の equals には関数を渡します");
  if (options.signal?.aborted) return () => {};

  const equals = options.equals ?? Object.is;
  let prev = select(source.get());
  const off = adoptSubscribe(source)(value => {
    const next = select(value);
    if (equals(prev, next)) return;
    const before = prev;
    prev = next;
    effect(next, before);
  }, { signal: options.signal });

  if (options.immediate) {
    try {
      effect(prev, undefined);
    } catch (error) {
      off();
      throw error;
    }
  }
  return off;
}
