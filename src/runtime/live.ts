// 外の値(LiveValue)の購読を、signal の中断と解除関数のどちらでも 1 回だけ外れる形に包む。

import type { LiveValue } from "../define.ts";

type ChangeObserver = (listener: () => void, options?: { signal?: AbortSignal }) => () => void;
const changeObservers = new WeakMap<object, ChangeObserver>();

/** Poetic の値は公開の購読通知より先に、描画のための変更を知らせる。 */
export function registerLiveObserver<T extends object>(source: T, observe: ChangeObserver): T {
  changeObservers.set(source, observe);
  return source;
}

export function observeLive<T>(source: LiveValue<T>, listener: () => void, options?: { signal?: AbortSignal }): () => void {
  const observe = changeObservers.get(source);
  return observe ? observe(listener, options) : adoptSubscribe(source)(listener, options);
}

/**
 * 外の subscribe を包む(source のメソッドとして呼ぶ)。戻り値が関数なら、signal の中断か、包んだ側の戻り値の呼び出しの、先に来たほうで 1 回だけ呼ぶ。
 * signal を尊重するアダプタで二重に外れても、アダプタの解除関数は 1 回しか呼ばない。戻り値は常に関数
 */
export function adoptSubscribe<T>(source: LiveValue<T>) {
  return (listener: (value: T) => void, options?: { signal?: AbortSignal }): (() => void) => {
    const result = source.subscribe(listener, options);
    if (typeof result !== "function") return () => {};
    const signal = options?.signal;
    let done = false;
    const off = () => {
      if (done) return;
      done = true;
      signal?.removeEventListener("abort", off);
      result();
    };
    if (signal?.aborted) off();
    else signal?.addEventListener("abort", off, { once: true });
    return off;
  };
}
