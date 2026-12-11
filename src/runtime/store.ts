// 同じオブジェクトを使うスタンザで、状態とアクションを共有する。

import type { ActionsLive, LiveValue, Store } from "../define.ts";
import { batch, queueNotification } from "./batch.ts";
import { createState, subscribeTo } from "./state.ts";

const stores = new WeakMap<object, Set<() => void>>();

type StoreTransitions<S> = Record<string, (state: S, ...args: any[]) => S>;

export function createStore<S extends object, F extends StoreTransitions<S>>(
  options: { initial: S; actions: F },
): Store<S, ActionsLive<F>> {
  if (!options || typeof options !== "object") throw new TypeError("createStore には { initial, actions } を渡します");
  const { initial, actions } = options;
  if (!initial || typeof initial !== "object") throw new TypeError("ストアの initial にはオブジェクトを渡します");
  if (!actions || typeof actions !== "object" || !Object.values(actions).every(fn => typeof fn === "function")) {
    throw new TypeError("ストアの actions には状態を返す関数を渡します");
  }
  const observers = new Set<() => void>();
  const state = createState("store", initial, () => batch(() => {
    for (const observer of observers) observer();
    queueNotification(state, state.prepareNotification);
  }));
  const bound = Object.fromEntries(Object.entries(actions).map(([name, transition]) => [
    name, (...args: unknown[]) => state.set(transition(state.get(), ...args)),
  ])) as unknown as ActionsLive<F>;
  const store = Object.freeze({ get: state.get, subscribe: state.subscribe, actions: Object.freeze(bound) });
  stores.set(store, observers);
  return store;
}

export const isStore = (value: unknown): boolean => typeof value === "object" && value !== null && stores.has(value);

/** 描画とチャネルは変更をその場で検知し、公開の subscribe とは別にキューへ積む。 */
export function observeStore(store: LiveValue<unknown>, observer: () => void, options?: { signal?: AbortSignal }): (() => void) | undefined {
  const observers = stores.get(store);
  return observers && subscribeTo(observers, observer, options);
}
