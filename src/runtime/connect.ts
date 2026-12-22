// connect の起動と、connect の use(ハンドル)の解決。

import { HANDLE, type HandleInfo, type HandlerTools } from "../define.ts";
import { initialValue, rowInitialValue } from "./initial.ts";
import type { Instance } from "./context.ts";
import { handleOf, islandOf, rawOf } from "./handle.ts";
import { observeLive, registerLiveObserver } from "./live.ts";
import { operation } from "./operation.ts";
import { owned } from "./ownership.ts";
import { rowsLive } from "./rows-live.ts";
import { deriveAt } from "./values.ts";
import { userCode } from "./watch.ts";
import { guard } from "./error.ts";
import { handleCommand } from "./command.ts";
import { subscribeTo } from "./state.ts";
import type { StoreEntry } from "./context.ts";

export function handlerTools(inst: Instance): HandlerTools {
  return { signal: inst.signal, use: handle => useIn(inst, handle) };
}

/** 配置されたインスタンスの connect を呼ぶ。アンマウントすると signal が中断される。 */
export function connectInstance(inst: Instance) {
  const { signal } = inst;
  if (signal.aborted) return;
  userCode(() => {
    for (const connect of inst.def.connects) {
      connect({
        ...handlerTools(inst),
        unsafeElement: handle => rawOf(handle) as HTMLElement,
      });
    }
  });
}

function useIn(inst: Instance, handle: unknown): never {
  const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
  if (!info) throw new TypeError(`${inst.def.id}: use に渡せない値です`);
  if (info.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザ(${info.owner.id})のハンドルを use しています`);
  switch (info.kind) {
    case "state": return inst.states[info.index]!.view as never;
    case "actions": return inst.actions[info.index] as never;
    case "needs": return inst.deps as never;
    case "context": return inst.contextValues[info.index] as never;
    case "store": {
      const entry = inst.stores[info.index]!;
      // ストアの状態が残っても、購読は読んでいるスタンザと一緒に止める。
      const signalFor = (options?: { signal?: AbortSignal }) =>
        options?.signal ? AbortSignal.any([inst.signal, options.signal]) : inst.signal;
      const subscribe: StoreEntry["subscribe"] = (listener, options) => {
        return entry.subscribe(state => guard(inst.def.id, "subscribe", () => listener(state)), { signal: signalFor(options) });
      };
      return registerLiveObserver(
        Object.freeze({ get: entry.get, subscribe, actions: entry.actions }),
        (listener, options) => observeLive(entry, listener, { signal: signalFor(options) }),
      ) as never;
    }
    case "task": {
      const cell = inst.states[inst.def.tasks[info.index]!.state]!;
      const run = operation(inst, `$task${info.index}`) as unknown as (arg?: unknown) => Promise<void>;
      return registerLiveObserver(Object.freeze({ get: cell.get, subscribe: cell.subscribe, run }), cell.observe) as never;
    }
    case "command": {
      const command = inst.def.commands[info.index]!;
      const send = operation(inst, `$cmd${info.index}`);
      return Object.freeze({
        send: (arg?: unknown) => send(arg),
        handle: (fn: unknown, options?: { signal?: unknown }) => handleCommand(inst.def.id, command, fn, options),
      }) as never;
    }
    case "derive": {
      const cell = inst.derived[info.index]!;
      const view = Object.freeze({
        get: () => deriveAt(inst, info.index),
        subscribe(listener: (value: object) => void, options?: { signal?: AbortSignal }) {
          if (cell.last === undefined) cell.last = deriveAt(inst, info.index);
          return subscribeTo(cell.listeners, listener, options);
        },
      });
      return registerLiveObserver(view, (listener, options) => {
        const signal = options?.signal ? AbortSignal.any([inst.signal, options.signal]) : inst.signal;
        if (signal.aborted) return () => {};
        if (!cell.observed?.listeners.size) cell.observed = { value: view.get(), listeners: new Set() };
        return subscribeTo(cell.observed.listeners, listener, { signal });
      }) as never;
    }
    case "initial": {
      const index = info.index;
      const row = inst.def.initials[index]!.row !== undefined;
      return Object.freeze(row
        ? { get: (key: string | readonly string[]) => rowInitialValue(inst, index, key) }
        : { get: () => initialValue(inst, index) }) as never;
    }
    case "each": return rowsLive(inst, info.index) as never;
    case "ref": {
      const tag = inst.def.refs[info.name]!;
      if (tag === "island") {
        // Island は DOM 要素を渡す。中はランタイムの外で、外のライブラリが自由に書いてよい
        if (owned(inst.root, "template[data-each]").some(t => (t as HTMLTemplateElement).content.querySelector(`[data-island][data-ref="${info.name}"]`))) {
          throw new Error(`${inst.def.id}: Island ${info.name} は一覧の行の中にあります。use(rows).ref(key, ${info.name}) で引きます`);
        }
        const el = owned(inst.root, `[data-island][data-ref="${info.name}"]`)[0];
        if (!el) throw new Error(`${inst.def.id}: Island ${info.name} の要素が見つかりません`);
        return islandOf(el) as never;
      }
      // 一覧の行の中の ref は行ごとにあるので、use(rows).ref(key, ref) で引く
      for (const template of owned(inst.root, "template[data-each]") as HTMLTemplateElement[]) {
        const inRow = [...template.content.querySelectorAll(`[data-ref="${info.name}"]`)].some(el => !el.closest("[data-stanza]"));
        if (inRow) throw new Error(`${inst.def.id}: ref ${info.name} は一覧の行の中にあります。use(rows).ref(key, ${info.name}) で引きます`);
      }
      const el = owned(inst.root, `[data-ref="${info.name}"]`)[0];
      if (!el) throw new Error(`${inst.def.id}: ref ${info.name} の要素が見つかりません`);
      if (el.localName !== tag) throw new Error(`${inst.def.id}: ref ${info.name} は <${tag}> のはずですが <${el.localName}> です`);
      return handleOf(el) as never;
    }
  }
}
