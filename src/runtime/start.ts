// スタンザのインスタンスを起動する(状態、ストア、子、最初の描画、connect)。

import type { Def } from "../define.ts";
import { writeChannel } from "./channel-write.ts";
import { connectInstance } from "./connect.ts";
import { type Instance, type StoreEntry, defs, instances } from "./context.ts";
import { inputsOf, resolveDeps } from "./deps.ts";
import { adoptSubscribe } from "./live.ts";
import { ownedStanzas } from "./ownership.ts";
import { createState } from "./state.ts";
import { provide, provided } from "./store.ts";
import { createTable, registerSubtree, trackChild } from "./table.ts";
import { createTask } from "./task.ts";
import { sendCommand } from "./command.ts";
import { update } from "./update.ts";
import { runtimeWrite } from "./watch.ts";
import { fail, guard } from "./error.ts";

export function start(def: Def, root: Element, parentSignal: AbortSignal, deps: Record<string, unknown> | undefined): Instance {
  const own = new AbortController();
  const inst: Instance = {
    def, root, deps,
    signal: AbortSignal.any([parentSignal, own.signal]),
    mounted: false,
    states: [], actions: [], children: new Map(), rows: [], eachSites: [], eachAbsent: [], eachState: [], table: createTable(root), deriveRound: undefined, attached: new Map(),
    rendering: false, dirty: false,
    derived: def.derives.map(() => ({ last: undefined, listeners: new Set() })), inputs: undefined,
    stores: [],
    stop: () => own.abort(),
  };
  inst.states = def.states.map(s => createState(def.id, s.initial, () => update(inst)));
  inst.actions = def.actions.map(a => {
    const state = inst.states[a.state]!;
    return Object.fromEntries(Object.entries(a.fns).map(([name, fn]) => [name, (...args: unknown[]) => state.set(fn(state.get(), ...args))]));
  });
  // 名前のない操作:defineTask の実行($task番号)と、defineCommand の送信($cmd番号)
  inst.actions.push(Object.fromEntries([
    ...def.tasks.map((task, i) => [`$task${i}`, createTask(inst, task)]),
    ...def.commands.map((command, i) => [`$cmd${i}`, (...args: unknown[]) => { if (!inst.signal.aborted) sendCommand(command, args[0]); }]),
  ]));
  if (def.needs && !deps) throw new Error(`${def.id} は定義関数の引数で props を受け取りますが、置き場所で属性が渡されていません`);
  // 起動に失敗したら、ここまでに付けた購読と提供を外す(親が生きていても残らない)
  try { boot(inst); } catch (error) { own.abort(); throw error; }
  return inst;
}

function boot(inst: Instance) {
  const { def, root } = inst;
  // フォリオが提供するストア(子が起動する前に)
  for (const p of def.provides) {
    const by = `フォリオ ${def.id}`;
    if ("live" in p.source) {
      // 外の値:get はメソッドとして呼び、subscribe は解除関数も中断のときに呼ぶ
      const live = p.source.live;
      provide(p.store, { get: () => live.get(), subscribe: adoptSubscribe(live) as StoreEntry["subscribe"], actions: p.source.actions as StoreEntry["actions"], by }, inst.signal);
      continue;
    }
    const cell = inst.states[p.source.state]!;
    provide(p.store, { get: cell.get, subscribe: cell.subscribe as StoreEntry["subscribe"], actions: Object.freeze(inst.actions[p.source.actions]!), by }, inst.signal);
  }
  // 外の値(LiveValue)を写すチャネル。変わったら、そのチャネルだけを書き直す(フォリオは描き直さない)
  for (const write of def.writes) {
    if (!("live" in write.source)) continue;
    adoptSubscribe(write.source.live)(() => {
      if (!inst.signal.aborted) guard(def.id, "channel", () => runtimeWrite(() => writeChannel(inst, write)));
    }, { signal: inst.signal });
  }
  // defineStore したストア。変わったら描き直す
  inst.stores = def.stores.map(store => {
    const entry = provided.get(store);
    if (!entry) {
      throw new Error(`${def.id}: ストア ${store.name} が提供されていません。フォリオの stores に ${store.name}.from(state, actions) を書きます`);
    }
    // 外の値のストアなら、外の subscribe に例外を返さない
    entry.subscribe(() => guard(def.id, "subscribe", () => update(inst)), { signal: inst.signal });
    return entry;
  });
  instances.set(root, inst);
  inst.signal.addEventListener("abort", () => instances.delete(root), { once: true });

  // 束縛・条件の表を作る(子を動かす前に。子の記録が、置いた単位に載る)
  inst.deriveRound = new Map();   // 表を作る間は、派生を 1 回だけ計算する
  try { registerSubtree(inst, root); } finally { inst.deriveRound = undefined; }

  // 1. 子を動かす。一覧の行のスタンザは描画時に動かす。
  for (const el of ownedStanzas(root)) {
    if (inst.signal.aborted) break;   // 子の connect が単位を止めた。残りの子は起動しない
    if (el.hasAttribute("data-key") || inst.children.has(el) || instances.has(el)) continue;   // 先に mount したものは別に動いている
    const childDef = defById(el.getAttribute("data-stanza")!);
    inst.children.set(el, start(childDef, el, inst.signal, resolveDeps(inst, el)));
    trackChild(inst, el);
  }

  // 2. 最初の描画(ビルドした HTML と同じはずだが、書き手の値で揃える)。一覧の行の子と条件の子もここで動く
  update(inst);
  inst.mounted = true;
  inst.inputs = inputsOf(inst);   // 親が次に描き直すとき、入力が変わっていなければ描き直さない

  // 3. connect は最初の描画後に動かす
  connectInstance(inst);
}

/** 起動に失敗した、後から置いたスタンザの根の要素。行や条件が外すまで、起動し直さない */
export const failed = new WeakSet<Element>();

/**
 * 描き直しの中で子のスタンザを起動する。親が起動を終えていれば(一覧の行、条件、差し込み口の中身)、子の失敗は子で閉じ込める:
 * 知らせて、要素は置いたまま動かさない(親の描き直しのたびに起動し直さない)。親の起動の中なら、呼び出し元に投げる
 */
export function startChild(inst: Instance, el: Element): Instance | undefined {
  const def = defById(el.getAttribute("data-stanza")!);
  if (!inst.mounted) return start(def, el, inst.signal, resolveDeps(inst, el));
  if (failed.has(el)) return undefined;
  try { return start(def, el, inst.signal, resolveDeps(inst, el)); }
  catch (error) { failed.add(el); fail(def.id, "start", error); return undefined; }
}

export function defById(id: string): Def {
  const def = defs.get(id);
  if (!def) throw new Error(`スタンザ ${id} の定義が見つかりません。HTML とページの置き場所が食い違っています`);
  return def;
}
