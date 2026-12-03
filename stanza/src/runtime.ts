// ブラウザでの実体。ビルドした HTML の data-stanza から定義を引き、インスタンスを作る。
// DOM は作らない。書くのは data-bind の属性と、チャネルの属性・CSS 変数だけ。

import { defOf, HANDLE, registry, type Def, type HandleInfo, type Lease, type PageValue, type StateLive } from "./define.ts";
import type { ChannelValue, Shape } from "./channel.ts";
import { attrText } from "./attr.ts";

interface Instance {
  def: Def;
  root: Element;
  signal: AbortSignal;
  states: StateLive<object>[];
  actions: Record<string, (...args: unknown[]) => void>[];
  deps: Record<string, unknown> | undefined;
  children: Map<Def, Instance>;
  leases: Set<string>;
  api: unknown;
  scheduled: boolean;
}

const instances = new WeakMap<Element, Instance>();

export function boot(page: PageValue) {
  const def = defOf(page);
  const app = new AbortController();
  const root = document.documentElement;
  if (root.dataset.stanza !== def.id) throw new Error(`この HTML は ${def.id} から作られていません`);
  start(def, root, app.signal, undefined);
  delegate(app.signal);
  return { stop: () => app.abort() };
}

function createState<S extends object>(initial: S, onChange: () => void): StateLive<S> {
  let value = structuredClone(initial);
  const listeners = new Set<(state: S) => void>();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      onChange();
      for (const listener of listeners) listener(value);
    },
    subscribe(listener, options) {
      listeners.add(listener);
      const off = () => { listeners.delete(listener); };
      options?.signal?.addEventListener("abort", off, { once: true });
      return off;
    },
  };
}

/** root の中で、自分(root のスタンザ)が持つ要素だけを集める。入れ子のスタンザの中は含めない。 */
function owned(root: Element, selector: string): Element[] {
  const all = [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
  return all.filter(el => ownerElement(el) === root);
}

function ownerElement(el: Element): Element | null {
  return el.closest("[data-stanza]");
}

function start(def: Def, root: Element, parentSignal: AbortSignal, deps: Record<string, unknown> | undefined): Instance {
  const own = new AbortController();
  const inst: Instance = {
    def, root, deps,
    signal: AbortSignal.any([parentSignal, own.signal]),
    states: [], actions: [], children: new Map(), leases: new Set(), api: undefined, scheduled: false,
  };
  inst.states = def.states.map(s => createState(s.initial, () => schedule(inst)));
  inst.actions = def.actions.map(a => {
    const state = inst.states[a.state]!;
    return Object.fromEntries(Object.entries(a.fns).map(([name, fn]) => [name, (...args: unknown[]) => state.set(fn(state.get(), ...args))]));
  });
  if (def.needs && !deps) throw new Error(`${def.id} は依存(Needs)を宣言していますが、親が provide していません`);
  instances.set(root, inst);

  // 1. wire:子への依存を集める
  const provided = new Map<Def, Record<string, unknown>>();
  for (const wire of def.wires) {
    wire({
      signal: inst.signal,
      use: handle => useIn(inst, handle, "wire"),
      provide(child, values) { provided.set(defOf(child), values as Record<string, unknown>); },
    });
  }

  // 2. 子を動かす(依存される側を先に)
  // 子の根の要素は自分自身が data-stanza を持つので、親の要素から持ち主をたどる
  const childEls = [...root.querySelectorAll("[data-stanza]")].filter(el => el.parentElement?.closest("[data-stanza]") === root);
  const pending = new Map<Def, Element>();
  for (const el of childEls) {
    const id = el.getAttribute("data-stanza")!;
    const childDef = registry.get(id);
    if (!childDef) throw new Error(`スタンザ ${id} の定義が読み込まれていません`);
    pending.set(childDef, el);
  }
  const visiting = new Set<Def>();
  const startChild = (childDef: Def) => {
    if (inst.children.has(childDef)) return inst.children.get(childDef)!;
    if (visiting.has(childDef)) throw new Error(`${def.id}: 子の依存が循環しています(${childDef.id})`);
    visiting.add(childDef);
    const values = provided.get(childDef);
    let resolved: Record<string, unknown> | undefined;
    if (values) {
      resolved = {};
      for (const [key, value] of Object.entries(values)) {
        const depDef = typeof value === "function" ? safeDef(value) : undefined;
        if (depDef) {
          if (!pending.has(depDef)) throw new Error(`${def.id}: ${childDef.id} に渡した ${depDef.id} は、このスタンザに置かれていません`);
          resolved[key] = startChild(depDef).api;
        } else resolved[key] = value;
      }
    }
    const child = start(childDef, pending.get(childDef)!, inst.signal, resolved);
    inst.children.set(childDef, child);
    visiting.delete(childDef);
    return child;
  };
  for (const childDef of provided.keys()) {
    if (!pending.has(childDef)) throw new Error(`${def.id}: provide した ${childDef.id} は置かれていません`);
  }
  for (const childDef of pending.keys()) startChild(childDef);

  // 3. 最初の描画(ビルドした HTML と同じはずだが、書き手の値で揃える)
  render(inst);

  // 4. connect
  for (const connect of def.connects) {
    connect({
      signal: inst.signal,
      use: handle => useIn(inst, handle, "connect"),
      borrow: (channel, key) => borrow(inst, channel as ChannelValue<Shape>, key) as never,
    });
  }

  // 5. expose
  if (def.expose) inst.api = def.expose({ use: handle => useIn(inst, handle, "expose") });
  inst.signal.addEventListener("abort", () => instances.delete(root), { once: true });
  return inst;
}

function safeDef(value: unknown): Def | undefined {
  try { return defOf(value); } catch { return undefined; }
}

function useIn(inst: Instance, handle: unknown, stage: string): never {
  const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
  if (!info) {
    const childDef = safeDef(handle);
    if (!childDef) throw new TypeError(`${inst.def.id}: use に渡せない値です`);
    const child = inst.children.get(childDef);
    if (!child) {
      if (stage === "wire") throw new Error(`${inst.def.id}: wire の時点では子はまだ動いていません。依存として渡すなら provide にスタンザをそのまま渡します`);
      throw new Error(`${inst.def.id}: ${childDef.id} はこのスタンザに置かれていません`);
    }
    return child.api as never;
  }
  if (info.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザ(${info.owner.id})のハンドルを use しています`);
  switch (info.kind) {
    case "state": return inst.states[info.index] as never;
    case "actions": return inst.actions[info.index] as never;
    case "needs": return inst.deps as never;
    case "refs": {
      const result: Record<string, Element> = {};
      for (const [name, tag] of Object.entries(inst.def.refs)) {
        const el = owned(inst.root, `[data-ref="${name}"]`)[0];
        if (!el) throw new Error(`${inst.def.id}: ref ${name} の要素が見つかりません`);
        if (el.localName !== tag) throw new Error(`${inst.def.id}: ref ${name} は <${tag}> のはずですが <${el.localName}> です`);
        result[name] = el;
      }
      return result as never;
    }
  }
}

function schedule(inst: Instance) {
  if (inst.scheduled) return;
  inst.scheduled = true;
  queueMicrotask(() => { inst.scheduled = false; if (!inst.signal.aborted) render(inst); });
}

function writeSlot(channel: ChannelValue<Shape>, key: string, value: unknown) {
  const slot = channel.slot(key);
  const text = channel.shape[key]!.format(value);
  const root = document.documentElement;
  if (slot.target === "attr") root.setAttribute(slot.name, text);
  else root.style.setProperty(slot.name, text);
}

function render(inst: Instance) {
  for (const write of inst.def.writes) {
    const values = write.map(inst.states[write.state]!.get());
    for (const key of Object.keys(write.channel.shape)) {
      if (inst.leases.has(`${write.channel.name}.${key}`)) continue;
      writeSlot(write.channel, key, values[key]);
    }
  }
  for (const el of owned(inst.root, "[data-bind]")) {
    for (const entry of el.getAttribute("data-bind")!.split(" ")) {
      const [name, path] = entry.split(":") as [string, string];
      const [index, key] = path.split(".") as [string, string];
      const value = (inst.states[Number(index)]!.get() as Record<string, unknown>)[key];
      const text = attrText(name, value);
      if (text === null) el.removeAttribute(name);
      else el.setAttribute(name, text);
    }
  }
}

function borrow(inst: Instance, channel: ChannelValue<Shape>, key: string): Lease<unknown> {
  if (!inst.def.writes.some(w => w.channel === channel)) {
    throw new Error(`${inst.def.id}: チャネル ${channel.name} に write していないので借りられません`);
  }
  const id = `${channel.name}.${key}`;
  if (inst.leases.has(id)) throw new Error(`${inst.def.id}: ${id} はすでに借りています`);
  inst.leases.add(id);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    inst.leases.delete(id);
    render(inst);   // 確定した状態の値で上書きする
  };
  inst.signal.addEventListener("abort", release, { once: true });
  return {
    set(value) { if (!released) writeSlot(channel, key, value); },
    release,
  };
}

/** data-on の操作を、document に付けた 1 つのリスナーで配る。 */
function delegate(signal: AbortSignal) {
  const types = new Set<string>();
  for (const el of document.querySelectorAll("[data-on]")) {
    for (const entry of el.getAttribute("data-on")!.split(" ")) types.add(entry.split(":")[0]!);
  }
  for (const type of types) {
    document.addEventListener(type, event => {
      for (let el = event.target as Element | null; el; el = el.parentElement) {
        const entry = el.getAttribute("data-on")?.split(" ").find(e => e.startsWith(type + ":"));
        if (!entry) continue;
        const owner = ownerElement(el);
        const inst = owner && instances.get(owner);
        if (!inst) return;
        const name = entry.slice(type.length + 1);
        const action = inst.actions.map(a => a[name]).find(Boolean);
        if (!action) throw new Error(`${inst.def.id}: 操作 ${name} がありません`);
        action();
        return;
      }
    }, { signal });
  }
}
