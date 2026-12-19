// スタンザのインスタンスを起動する(状態、ストア、子、最初の描画、connect)。

import type { ContextContract, Def } from "../define.ts";
import { connectInstance } from "./connect.ts";
import { type Instance, defs, instances } from "./context.ts";
import { resolveContext } from "./di.ts";
import { inputsOf, resolveDeps } from "./deps.ts";
import { observeLive } from "./live.ts";
import { createState } from "./state.ts";
import { createTable, registerRoot, trackChild } from "./table.ts";
import { createTask } from "./task.ts";
import { sendCommand } from "./command.ts";
import { renderInitial, update } from "./update.ts";
import { fail } from "./error.ts";

export function start(
  def: Def,
  root: Element,
  parentSignal: AbortSignal,
  deps: Record<string, unknown> | undefined,
  parent?: Instance,
  contexts?: Map<ContextContract<any>, unknown>,
): Instance {
  const inherited = parent?.contexts ?? contexts;
  const own = new AbortController();
  const inst: Instance = {
    def, root, deps, parent,
    signal: AbortSignal.any([parentSignal, own.signal]),
    mounted: false,
    states: [], actions: [], children: new Map(), rows: [], eachSites: [], sites: new WeakMap(), siteSerial: 0, eachAbsent: [], eachState: [], table: createTable(root), deriveRound: undefined, attached: new Map(),
    rendering: false, dirty: false,
    derived: def.derives.map(() => ({ last: undefined, listeners: new Set() })), inputs: undefined,
    stores: def.stores,
    contexts: inherited,
    contextValues: def.contexts.map(contract => resolveContext(def.id, contract, inherited)),
    stop: () => own.abort(),
  };
  inst.states = def.states.map(s => createState(def.id, s.initial, () => update(inst), inst.signal));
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
  // 起動に失敗したら、ここまでに付けた購読を外す(親が生きていても残らない)
  try { boot(inst); } catch (error) { own.abort(); throw error; }
  return inst;
}

function boot(inst: Instance) {
  const { root } = inst;
  for (const store of inst.stores) {
    observeLive(store, () => update(inst), { signal: inst.signal });
  }
  instances.set(root, inst);
  inst.signal.addEventListener("abort", () => instances.delete(root), { once: true });

  // 束縛・条件の表を作る(子を動かす前に。子の記録が、置いた単位に載る)
  inst.deriveRound = new Map();   // 表を作る間は、派生を 1 回だけ計算する
  let children: Element[];
  try { children = registerRoot(inst); } finally { inst.deriveRound = undefined; }

  // 1. 子を動かす。一覧の行のスタンザは描画時に動かす。
  for (const el of children) {
    if (inst.signal.aborted) break;   // 子の connect が単位を止めた。残りの子は起動しない
    if (el.hasAttribute("data-key") || inst.children.has(el) || instances.has(el)) continue;   // 先に mount したものは別に動いている
    const childDef = defById(el.getAttribute("data-stanza")!);
    inst.children.set(el, start(childDef, el, inst.signal, resolveDeps(inst, el), inst));
    trackChild(inst, el);
  }

  // 2. 最初の描画(ビルドした HTML と同じはずだが、書き手の値で揃える)。一覧の行の子と条件の子もここで動く
  renderInitial(inst);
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
  if (!inst.mounted) return start(def, el, inst.signal, resolveDeps(inst, el), inst);
  if (failed.has(el)) return undefined;
  try { return start(def, el, inst.signal, resolveDeps(inst, el), inst); }
  catch (error) { failed.add(el); fail(def.id, "start", error); return undefined; }
}

export function defById(id: string): Def {
  const def = defs.get(id);
  if (!def) throw new Error(`スタンザ ${id} の定義が見つかりません。HTML とページの置き場所が食い違っています`);
  return def;
}
