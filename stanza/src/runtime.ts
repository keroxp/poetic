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
  /** 一覧ごとの、いまの項目(キー → 項目)。描画のたびに作り直す */
  rows: Map<string, object>[];
  /** 一覧の行に置いたスタンザのインスタンス(attach)。行の要素 → インスタンス */
  attached: Map<Element, Instance>;
  /** 一覧の行に置かれたとき、項目を引く場所 */
  host: { parent: Instance; index: number; key: string } | undefined;
  /** wire で provide した依存(present や attach で後から子を作るときにも使う) */
  provided: Map<Def, Record<string, unknown>>;
  /** connect と expose が動いている間の寿命。active が false の間は null */
  activation: AbortController | null;
  api: unknown;
  scheduled: boolean;
  stop(): void;
}

interface StartOptions {
  /** false なら、DOM と状態はあるが connect / expose を動かさない */
  active?: boolean;
  host?: Instance["host"];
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

function start(def: Def, root: Element, parentSignal: AbortSignal, deps: Record<string, unknown> | undefined, options: StartOptions = {}): Instance {
  const own = new AbortController();
  const inst: Instance = {
    def, root, deps,
    signal: AbortSignal.any([parentSignal, own.signal]),
    states: [], actions: [], children: new Map(), leases: new Set(), rows: [], attached: new Map(),
    host: options.host, provided: new Map(), activation: null, api: undefined, scheduled: false,
    stop: () => own.abort(),
  };
  inst.states = def.states.map(s => createState(s.initial, () => schedule(inst)));
  inst.actions = def.actions.map(a => {
    const state = inst.states[a.state]!;
    return Object.fromEntries(Object.entries(a.fns).map(([name, fn]) => [name, (...args: unknown[]) => state.set(fn(state.get(), ...args))]));
  });
  if (def.needs && !deps) throw new Error(`${def.id} は依存(Needs)を宣言していますが、親が provide していません`);
  if (def.item && !options.host) throw new Error(`${def.id} は Item() で項目を受け取るので、一覧の行に置きます`);
  instances.set(root, inst);
  inst.signal.addEventListener("abort", () => instances.delete(root), { once: true });

  // 1. wire:子への依存を集める
  for (const wire of def.wires) {
    wire({
      signal: inst.signal,
      use: handle => useIn(inst, handle, "wire"),
      provide(child, values) { inst.provided.set(defOf(child), values as Record<string, unknown>); },
    });
  }

  // 2. 子を動かす(依存される側を先に)
  // 子の根の要素は自分自身が data-stanza を持つので、親の要素から持ち主をたどる。一覧の行の子(data-key)は描画で動かす
  const childEls = ownedStanzas(root).filter(el => !el.hasAttribute("data-key"));
  const pending = new Map<Def, Element>();
  for (const el of childEls) pending.set(defById(el.getAttribute("data-stanza")!), el);
  const visiting = new Set<Def>();
  const startChild = (childDef: Def): Instance => {
    if (inst.children.has(childDef)) return inst.children.get(childDef)!;
    if (visiting.has(childDef)) throw new Error(`${def.id}: 子の依存が循環しています(${childDef.id})`);
    visiting.add(childDef);
    const resolved = resolveDeps(inst, childDef, depDef => {
      if (!pending.has(depDef)) throw new Error(`${def.id}: ${childDef.id} に渡した ${depDef.id} は、このスタンザに置かれていません`);
      return startChild(depDef).api;
    });
    const el = pending.get(childDef)!;
    const condition = el.getAttribute("data-stanza-active");
    const child = start(childDef, el, inst.signal, resolved, { active: condition === null || Boolean(valueAt(inst, el, condition)) });
    inst.children.set(childDef, child);
    visiting.delete(childDef);
    return child;
  };
  for (const childDef of inst.provided.keys()) {
    const placedLater = owned(root, "template[data-stanza-present], template[data-each]")
      .some(t => (t as HTMLTemplateElement).content.firstElementChild?.getAttribute("data-stanza") === childDef.id);
    if (!pending.has(childDef) && !placedLater) throw new Error(`${def.id}: provide した ${childDef.id} は置かれていません`);
  }
  for (const childDef of pending.keys()) startChild(childDef);

  // 3. 最初の描画(ビルドした HTML と同じはずだが、書き手の値で揃える)。一覧の行の子と present の子もここで動く
  render(inst);

  // 4, 5. connect と expose(active が false なら、true になるまで待つ)
  if (options.active !== false) activate(inst);
  return inst;
}

function defById(id: string): Def {
  const def = registry.get(id);
  if (!def) throw new Error(`スタンザ ${id} の定義が読み込まれていません`);
  return def;
}

/** root が直接持つ子のスタンザの根の要素。 */
function ownedStanzas(root: Element): Element[] {
  return [...root.querySelectorAll("[data-stanza]")].filter(el => el.parentElement?.closest("[data-stanza]") === root);
}

/** provide した依存を、子に渡す値にする。依存がスタンザなら、その API(動いていなければ undefined)。 */
function resolveDeps(inst: Instance, childDef: Def, sibling: (def: Def) => unknown = def => inst.children.get(def)?.api): Record<string, unknown> | undefined {
  const values = inst.provided.get(childDef);
  if (!values) return undefined;
  const resolved: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    const depDef = typeof value === "function" ? safeDef(value) : undefined;
    resolved[key] = depDef ? sibling(depDef) : value;
  }
  return resolved;
}

/** 振る舞いを動かす:connect を呼び、expose で API を作る。止めると connect の signal が中断され、API は undefined になる。 */
function activate(inst: Instance) {
  if (inst.activation || inst.signal.aborted) return;
  const activation = new AbortController();
  inst.activation = activation;
  const signal = AbortSignal.any([inst.signal, activation.signal]);
  for (const connect of inst.def.connects) {
    connect({
      signal,
      use: handle => useIn(inst, handle, "connect"),
      borrow: (channel, key) => borrow(inst, channel as ChannelValue<Shape>, key, signal) as never,
    });
  }
  if (inst.def.expose) inst.api = inst.def.expose({ use: handle => useIn(inst, handle, "expose") });
}

function deactivate(inst: Instance) {
  if (!inst.activation) return;
  inst.activation.abort();
  inst.activation = null;
  inst.api = undefined;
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
    case "item": return { get: () => hostItem(inst) } as never;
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

/**
 * 一覧を項目に合わせる。キーが同じ行は同じ要素を使い回し(フォーカスや入力中の値が残る)、
 * 新しいキーだけ <template data-each> を複製し、なくなったキーの行は外す。並びは moveBefore で直す。
 */
function reconcile(inst: Instance) {
  inst.def.eaches.forEach((each, index) => {
    const items = each.items(inst.states[each.state]!.get());
    const rows = new Map<string, object>();
    for (const item of items) {
      const key = each.key(item);
      if (rows.has(key)) throw new Error(`${inst.def.id}: 一覧のキー ${key} が重複しています`);
      rows.set(key, item);
    }
    inst.rows[index] = rows;
    const template = owned(inst.root, `template[data-each="${index}"]`)[0] as HTMLTemplateElement | undefined;
    if (!template) throw new Error(`${inst.def.id}: 一覧 ${index} のテンプレートが見つかりません`);
    const container = template.parentElement!;
    const existing = new Map<string, Element>();
    for (const el of container.children) {
      const key = el.getAttribute("data-key");
      if (key !== null) existing.set(key, el);
    }
    let cursor: Element = template;
    for (const key of rows.keys()) {
      let el = existing.get(key);
      existing.delete(key);
      if (!el) {
        el = (template.content.firstElementChild!.cloneNode(true)) as Element;
        el.setAttribute("data-key", key);
        container.insertBefore(el, cursor.nextSibling);
      } else if (cursor.nextElementSibling !== el) {
        // moveBefore は要素の状態(フォーカスなど)を保ったまま動かす。ない環境では insertBefore
        const move = (container as unknown as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
        if (move) move.call(container, el, cursor.nextSibling);
        else container.insertBefore(el, cursor.nextSibling);
      }
      cursor = el;
    }
    for (const el of existing.values()) {
      inst.attached.get(el)?.stop();
      inst.attached.delete(el);
      el.remove();
    }
    // 行がスタンザなら(attach)、行ごとにインスタンスを作る。項目が変わったら描き直す
    for (const el of container.children) {
      const key = el.getAttribute("data-key");
      const id = el.getAttribute("data-stanza");
      if (key === null || id === null) continue;
      const child = inst.attached.get(el);
      if (child) { render(child); continue; }
      const childDef = defById(id);
      inst.attached.set(el, start(childDef, el, inst.signal, resolveDeps(inst, childDef), { host: { parent: inst, index, key } }));
    }
  });
}

/** active と present:条件を見て、子の振る舞いを動かす・止める、子を DOM ごと置く・外す。 */
function lifecycle(inst: Instance) {
  for (const el of ownedStanzas(inst.root)) {
    const condition = el.getAttribute("data-stanza-active");
    const child = condition === null ? undefined : instances.get(el);
    if (!child) continue;
    if (valueAt(inst, el, condition!)) activate(child);
    else deactivate(child);
  }
  for (const template of owned(inst.root, "template[data-stanza-present]") as HTMLTemplateElement[]) {
    const id = template.content.firstElementChild!.getAttribute("data-stanza")!;
    const next = template.nextElementSibling;
    const current = next?.getAttribute("data-stanza") === id ? instances.get(next!) : undefined;
    const want = Boolean(valueAt(inst, template, template.getAttribute("data-stanza-present")!));
    const childDef = defById(id);
    if (want && !current) {
      const el = template.content.firstElementChild!.cloneNode(true) as Element;
      template.after(el);
      inst.children.set(childDef, start(childDef, el, inst.signal, resolveDeps(inst, childDef)));
    } else if (!want && current) {
      current.stop();
      next!.remove();
      inst.children.delete(childDef);
    }
  }
}

function hostItem(inst: Instance): object {
  const host = inst.host;
  const item = host && host.parent.rows[host.index]?.get(host.key);
  if (!item) throw new Error(`${inst.def.id}: 一覧の行の項目が見つかりません`);
  return item;
}

/** data-bind / data-on の値の場所(Binding.path)から、いまの値を引く。 */
function valueAt(inst: Instance, el: Element, path: string): unknown {
  const [source, key] = path.split(".") as [string, string];
  if (source === "i") return (hostItem(inst) as Record<string, unknown>)[key];
  if (source.startsWith("d")) {
    const derive = inst.def.derives[Number(source.slice(1))]!;
    return (derive.fn(inst.states[derive.state]!.get()) as Record<string, unknown>)[key];
  }
  if (source.startsWith("r")) {
    const row = el.closest("[data-key]");
    const item = row && inst.rows[Number(source.slice(1))]?.get(row.getAttribute("data-key")!);
    if (!item) throw new Error(`${inst.def.id}: 行の項目が見つかりません(${path})`);
    return (item as Record<string, unknown>)[key];
  }
  return (inst.states[Number(source)]!.get() as Record<string, unknown>)[key];
}

function render(inst: Instance) {
  reconcile(inst);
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
      const value = valueAt(inst, el, path);
      if (name === "#text") {
        const text = value === undefined || value === null ? "" : String(value);
        if (el.textContent !== text) el.textContent = text;
        continue;
      }
      const text = attrText(name, value);
      if (text === null) el.removeAttribute(name);
      else el.setAttribute(name, text);
    }
  }  lifecycle(inst);
}

function borrow(inst: Instance, channel: ChannelValue<Shape>, key: string, signal: AbortSignal): Lease<unknown> {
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
  signal.addEventListener("abort", release, { once: true });   // 振る舞いが止まったら返す
  return {
    set(value) { if (!released) writeSlot(channel, key, value); },
    release,
  };
}

/** data-on の操作を、document に付けた 1 つのリスナーで配る。 */
function delegate(signal: AbortSignal) {
  const types = new Set<string>();
  // 一覧の行のテンプレートの中も見る(最初は行が 1 つもないことがある)
  const sources = [document, ...[...document.querySelectorAll("template")].map(t => t.content)];
  for (const source of sources) {
    for (const el of source.querySelectorAll("[data-on]")) {
      for (const entry of el.getAttribute("data-on")!.split(" ")) types.add(entry.split(":")[0]!);
    }
  }
  for (const type of types) {
    document.addEventListener(type, event => {
      for (let el = event.target as Element | null; el; el = el.parentElement) {
        const entry = el.getAttribute("data-on")?.split(" ").find(e => e.startsWith(type + ":"));
        if (!entry) continue;
        const owner = ownerElement(el);
        const inst = owner && instances.get(owner);
        if (!inst) return;
        const [name, arg] = entry.slice(type.length + 1).split("=") as [string, string | undefined];
        const action = inst.actions.map(a => a[name]).find(Boolean);
        if (!action) throw new Error(`${inst.def.id}: 操作 ${name} がありません`);
        if (arg) action(valueAt(inst, el, arg));
        else action();
        return;
      }
    }, { signal });
  }
}
