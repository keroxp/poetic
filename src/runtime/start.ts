// スタンザのインスタンスを初期化する(状態、ストア、子、最初の描画、connect)。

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
  // 名前のないアクション:defineTask の実行($task番号)と、defineCommand の送信($cmd番号)
  inst.actions.push(Object.fromEntries([
    ...def.tasks.map((task, i) => [`$task${i}`, createTask(inst, task)]),
    ...def.commands.map((command, i) => [`$cmd${i}`, (...args: unknown[]) => { if (!inst.signal.aborted) sendCommand(command, args[0]); }]),
  ]));
  if (def.needs && !deps) throw new Error(`${def.id} はスタンザの引数で props を受け取りますが、JSX の属性が渡されていません`);
  // 初期化に失敗したら、ここまでに付けた購読を解除する(親が生きていても残らない)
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

  // バインディング・条件の表を作る(子を動かす前に。子のレコードが、配置したユニットに載る)
  inst.deriveRound = new Map();   // 表を作る間は、派生を 1 回だけ計算する
  let children: Element[];
  try { children = registerRoot(inst); } finally { inst.deriveRound = undefined; }

  // 1. 子を動かす。一覧の行のスタンザは描画時に動かす。
  for (const el of children) {
    if (inst.signal.aborted) break;   // 子の connect がインスタンスを止めた。残りの子は初期化しない
    if (el.hasAttribute("data-key") || inst.children.has(el) || instances.has(el)) continue;   // 先に mount したものは別に動いている
    const childDef = defById(el.getAttribute("data-stanza")!);
    inst.children.set(el, start(childDef, el, inst.signal, resolveDeps(inst, el), inst));
    trackChild(inst, el);
  }

  // 2. 最初の描画(ビルドした HTML と同じはずだが、インスタンスの値で揃える)。一覧の行の子と条件の子もここで動く
  renderInitial(inst);
  inst.mounted = true;
  inst.inputs = inputsOf(inst);   // 親が次に再描画するとき、入力が変わっていなければ再描画しない

  // 3. connect は最初の描画後に動かす
  connectInstance(inst);
}

/** 初期化に失敗した、後から配置したスタンザのルート要素。行や条件によって取り除かれるまで、初期化し直さない */
export const failed = new WeakSet<Element>();

/**
 * 再描画の中で子のスタンザを初期化する。親が初期化を終えていれば(一覧の行、条件、スロットの子要素)、子の失敗は子で閉じ込める:
 * 通知して、要素は配置したまま動かさない(親の再描画のたびに初期化し直さない)。親の初期化の中なら、呼び出し元に投げる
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
  if (!def) throw new Error(`スタンザ ${id} の定義が見つかりません。HTML とページのスタンザが食い違っています`);
  return def;
}
