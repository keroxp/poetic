// 同じオブジェクトを使うスタンザで、状態とアクションを共有する。

import type { ActionsLive, Store } from "../define.ts";
import { queueNotification } from "./batch.ts";
import { registerLiveObserver } from "./live.ts";
import { createState } from "./state.ts";

const stores = new WeakSet<object>();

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
  const state = createState("store", initial, () => queueNotification(state, state.prepareNotification));
  const bound = Object.fromEntries(Object.entries(actions).map(([name, transition]) => [
    name, (...args: unknown[]) => state.set(transition(state.get(), ...args)),
  ])) as unknown as ActionsLive<F>;
  const store = Object.freeze({ get: state.get, subscribe: state.subscribe, actions: Object.freeze(bound) });
  stores.add(store);
  return registerLiveObserver(store, state.observe);
}

export const isStore = (value: unknown): boolean => typeof value === "object" && value !== null && stores.has(value);
