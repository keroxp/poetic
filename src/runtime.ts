/// <reference types="vite/client" />
// ブラウザでの実体。ビルドした HTML の data-stanza から定義を引き、インスタンスを作る。
// DOM は作らない。書くのは data-bind の属性と、チャネルの属性・CSS 変数だけ。
// 描き直しは同期:アクションから戻った時点で DOM は新しい状態に揃っている。

import { applyTest, defOf, dig, ensureDefined, HANDLE, parsePath, registry, type Def, type Source, type ElementHandle, type HandleInfo, type Lease, type PageValue, type RefMarker, type RowsLive, type StateView } from "./define.ts";
import type { ChannelValue, Shape } from "./channel.ts";
import { attrText } from "./attr.ts";

interface Instance {
  def: Def;
  root: Element;
  signal: AbortSignal;
  /** 置いた親。active は親から子孫へ伝わる */
  parent: Instance | undefined;
  /** 自分の active の条件(なければ true)。動くのは、自分と祖先がすべて true のとき */
  enabled: boolean;
  /** 最初の描画を終えたか(focus の束縛は、最初の描画では動かさない) */
  mounted: boolean;
  states: StateCell<object>[];
  actions: Record<string, (...args: unknown[]) => void>[];
  deps: Record<string, unknown> | undefined;
  /** 固定で置いた子(present と条件の子を含む)。根の要素 → インスタンス。同じスタンザを何度置いてもよい */
  children: Map<Element, Instance>;
  leases: Set<string>;
  /** 一覧ごとの、いまの項目(キー → 項目)。描画のたびに作り直す */
  rows: Map<string, object>[];
  /** 一覧の行に置いたスタンザのインスタンス(attach)。行の要素 → インスタンス */
  attached: Map<Element, Instance>;
  /** 一覧の行に置かれたとき、項目を引く場所 */
  host: { parent: Instance; index: number; key: string } | undefined;
  /** connect と expose が動いている間の寿命。active が false の間は null */
  activation: AbortController | null;
  api: unknown;
  /** 描き直しの最中か。最中に状態が変わったら dirty を立て、終わってからもう一度描く */
  rendering: boolean;
  dirty: boolean;
  /** use(derive) で購読された派生の値(前の値と、知らせる先) */
  derived: { last: object | undefined; listeners: Set<(value: object) => void> }[];
  /** 親から受け取った入力(項目と束縛)の前の値。変わったときだけ描き直す */
  inputs: unknown[] | undefined;
  stop(): void;
}

interface StartOptions {
  /** false なら、DOM と状態はあるが connect / expose を動かさない */
  active?: boolean;
  host?: Instance["host"];
  parent?: Instance;
}

const instances = new WeakMap<Element, Instance>();

export function boot(page: PageValue) {
  const def = defOf(page);
  const app = new AbortController();
  const root = document.documentElement;
  if (root.dataset.stanza !== def.id) throw new Error(`この HTML は ${def.id} から作られていません`);
  if (import.meta.env.DEV) watch(app.signal);
  start(def, root, app.signal, undefined);
  delegate(app.signal);
  return { stop: () => app.abort() };
}

interface StateCell<S> extends StateView<S> {
  /** 状態を変える。書き手には渡さない(アクションだけが呼ぶ) */
  set(next: S): void;
  /** 書き手に渡す、読むだけの実体 */
  view: StateView<S>;
  /** 前に知らせてから変わったか */
  changed: boolean;
  notify(): void;
}

/** 状態。set するとその場で描き直し(update)、描き終えてから subscribe の関数を呼ぶ。 */
function createState<S extends object>(initial: S, onChange: () => void): StateCell<S> {
  let value = structuredClone(initial);
  const listeners = new Set<(state: S) => void>();
  const cell: StateCell<S> = {
    changed: false,
    view: undefined as unknown as StateView<S>,
    get: () => value,
    set(next: S) {
      if (Object.is(next, value)) return;
      value = next;
      cell.changed = true;
      onChange();
    },
    subscribe(listener: (state: S) => void, options?: { signal?: AbortSignal }) {
      listeners.add(listener);
      const off = () => { listeners.delete(listener); };
      options?.signal?.addEventListener("abort", off, { once: true });
      return off;
    },
    notify() {
      cell.changed = false;
      for (const listener of [...listeners]) userCode(() => listener(value));
    },
  };
  cell.view = Object.freeze({ get: cell.get, subscribe: cell.subscribe });
  return cell;
}

/** root の中で、自分(root のスタンザ)が持つ要素だけを集める。入れ子のスタンザと、島(Island)の中は含めない。 */
function owned(root: Element, selector: string): Element[] {
  const all = [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
  return all.filter(el => ownerElement(el) === root && !el.parentElement?.closest("[data-island]"));
}

/**
 * el を持つスタンザの根の要素(el がスタンザの根なら el 自身)。
 * 差し込み口(data-slot)の要素は、それを書いたスタンザ(置かれた側)のもの。
 * 差し込み口の中身は、その差し込み口を持つスタンザを置いた側のもの。
 */
function ownerElement(el: Element): Element | null {
  const hit = el.closest("[data-stanza], [data-slot]");
  if (!hit || hit.hasAttribute("data-stanza")) return hit;
  if (hit === el) return el.parentElement && ownerElement(el.parentElement);   // 差し込み口の要素そのもの
  const host = ownerElement(hit);   // 差し込み口を持つスタンザ(置かれた側)
  return host && placementOwner(host);
}

/** スタンザの根の要素を置いた側(親)のスタンザの根の要素。差し込み口の直下なら、中身の持ち主。 */
function placementOwner(stanzaRoot: Element): Element | null {
  const parent = stanzaRoot.parentElement;
  if (!parent) return null;
  if (parent.hasAttribute("data-slot")) {
    const host = ownerElement(parent);   // 差し込み口を持つスタンザ
    return host && placementOwner(host);
  }
  return ownerElement(parent);
}

function start(def: Def, root: Element, parentSignal: AbortSignal, deps: Record<string, unknown> | undefined, options: StartOptions = {}): Instance {
  const own = new AbortController();
  const inst: Instance = {
    def, root, deps,
    signal: AbortSignal.any([parentSignal, own.signal]),
    parent: options.parent, enabled: options.active !== false, mounted: false,
    states: [], actions: [], children: new Map(), leases: new Set(), rows: [], attached: new Map(),
    host: options.host, activation: null, api: undefined, rendering: false, dirty: false,
    derived: def.derives.map(() => ({ last: undefined, listeners: new Set() })), inputs: undefined,
    stop: () => { deactivate(inst); own.abort(); },
  };
  inst.states = def.states.map(s => createState(s.initial, () => update(inst)));
  inst.actions = def.actions.map(a => {
    const state = inst.states[a.state]!;
    return Object.fromEntries(Object.entries(a.fns).map(([name, fn]) => [name, (...args: unknown[]) => state.set(fn(state.get(), ...args))]));
  });
  if (def.needs && !deps) throw new Error(`${def.id} は依存(useNeeds)を宣言していますが、置き場所で属性として渡されていません`);
  if (def.item && !options.host) throw new Error(`${def.id} は useItem() で項目を受け取るので、一覧の行に置きます`);
  instances.set(root, inst);
  inst.signal.addEventListener("abort", () => instances.delete(root), { once: true });

  // 1. 子を動かす(依存される側を先に)
  // 子の根の要素は自分自身が data-stanza を持つので、親の要素から持ち主をたどる。一覧の行の子(data-key)は描画で動かす
  const childEls = ownedStanzas(root).filter(el => !el.hasAttribute("data-key"));
  const visiting = new Set<Element>();
  const startChild = (el: Element): void => {
    if (inst.children.has(el)) return;
    const childDef = defById(el.getAttribute("data-stanza")!);
    if (visiting.has(el)) throw new Error(`${def.id}: 子の依存が循環しています(${childDef.id})`);
    visiting.add(el);
    const resolved = resolveDeps(inst, el, depEl => {
      if (!childEls.includes(depEl)) throw new Error(`${def.id}: ${childDef.id} に渡したスタンザは、このスタンザに固定で置かれていません`);
      startChild(depEl);   // 依存される側を先に動かす
    });
    inst.children.set(el, start(childDef, el, inst.signal, resolved, { parent: inst, active: activeAt(inst, el) }));
    visiting.delete(el);
  };
  for (const el of childEls) startChild(el);

  // 2. 最初の描画(ビルドした HTML と同じはずだが、書き手の値で揃える)。一覧の行の子と present の子もここで動く
  update(inst);
  inst.mounted = true;
  if (options.parent) inst.inputs = inputsOf(inst);   // 親が次に描き直すとき、入力が変わっていなければ描き直さない

  // 3, 4. connect と expose(自分か祖先の active が false なら、true になるまで待つ)
  if (isEnabled(inst)) activate(inst);
  return inst;
}

function defById(id: string): Def {
  const def = registry.get(id);
  if (!def) throw new Error(`スタンザ ${id} の定義が読み込まれていません`);
  return ensureDefined(def);
}

/** root が直接持つ子のスタンザの根の要素。 */
function ownedStanzas(root: Element): Element[] {
  return [...root.querySelectorAll("[data-stanza]")].filter(el => placementOwner(el) === root);
}

interface NeedSpec { action?: string; need?: string; arg?: string; state?: number; stanza?: string; ref?: string; bind?: string; value?: unknown }

/** 固定で置いた子のうち、ref={name} の付いたもの。 */
function childElementByRef(inst: Instance, name: string): Element | undefined {
  return ownedStanzas(inst.root).find(el => !el.hasAttribute("data-key") && el.getAttribute("data-stanza-ref") === name);
}

/** 固定で置いた子のうち、スタンザ def のもの。何か所にも置いていれば、どれか決められないので ref を使う。 */
function childElementByDef(inst: Instance, def: Def): Element | undefined {
  const found = ownedStanzas(inst.root).filter(el => !el.hasAttribute("data-key") && el.getAttribute("data-stanza") === def.id);
  if (found.length > 1) throw new Error(`${inst.def.id}: ${def.id} を ${found.length} か所に置いているので、スタンザでは指せません。useRef(${def.id.split("#")[1]}) と ref={…} で指します`);
  return found[0];
}

/** 置き場所で受け取った束縛の名前(親が描き直したら、値が変わったときだけ子も描き直す)。要素ごとに覚える。 */
const boundCache = new WeakMap<Element, string[]>();
function boundNeeds(el: Element): string[] {
  let names = boundCache.get(el);
  if (!names) {
    const text = el.getAttribute("data-stanza-needs");
    names = text === null ? [] : Object.entries(JSON.parse(text) as Record<string, NeedSpec>).filter(([, need]) => need.bind !== undefined).map(([name]) => name);
    boundCache.set(el, names);
  }
  return names;
}

/** 子が親から受け取る入力:行の項目の欄と、束縛で受け取った値。浅く比べる。 */
function inputsOf(child: Instance): unknown[] {
  const inputs: unknown[] = [];
  if (child.host) for (const [k, v] of Object.entries(hostItem(child))) inputs.push(k, v);
  for (const name of boundNeeds(child.root)) inputs.push(child.deps?.[name]);
  return inputs;
}

/** 入力が前と変わっていれば描き直す。 */
function updateIfChanged(child: Instance) {
  const next = inputsOf(child);
  const prev = child.inputs;
  if (prev && prev.length === next.length && prev.every((v, i) => Object.is(v, next[i]))) return;
  child.inputs = next;
  update(child);
}

/** 操作の名前から関数を引く。@ で始まるなら、置き場所で受け取った依存の関数。 */
function operation(inst: Instance, target: string): (...args: unknown[]) => void {
  let fn: unknown;
  if (target.startsWith("@")) fn = (inst.deps as Record<string, unknown> | undefined)?.[target.slice(1)];
  else fn = inst.actions.map(a => a[target]).find(Boolean);
  if (typeof fn !== "function") throw new Error(`${inst.def.id}: 操作 ${target} がありません`);
  return fn as (...args: unknown[]) => void;
}

/**
 * 子の根の要素の data-stanza-needs(置き場所の属性)から、子に渡す依存を作る。
 * アクションは呼べる関数、状態は読むだけの実体、スタンザはその API(読むたびに引くので、止まっている間は undefined)。
 */
function resolveDeps(inst: Instance, el: Element, ensure: (el: Element) => void = () => {}): Record<string, unknown> | undefined {
  const text = el.getAttribute("data-stanza-needs");
  if (text === null) return undefined;
  const spec = JSON.parse(text) as Record<string, NeedSpec>;
  const deps: Record<string, unknown> = {};
  for (const [name, need] of Object.entries(spec)) {
    if (need.action !== undefined || need.need !== undefined) {
      const action = operation(inst, need.action ?? `@${need.need}`);
      deps[name] = need.arg ? () => action(valueAt(inst, el, need.arg!)) : action;
    } else if (need.state !== undefined) {
      deps[name] = inst.states[need.state]!.view;
    } else if (need.bind !== undefined) {
      // 親の束縛(props)。読むたびに親のいまの値を引く
      Object.defineProperty(deps, name, { enumerable: true, get: () => valueAt(inst, el, need.bind!) });
    } else if (need.stanza !== undefined || need.ref !== undefined) {
      // 依存されるインスタンス。読むたびに引く(present で入れ替わっても、止まっていれば undefined)
      const find = () => need.ref !== undefined ? childElementByRef(inst, need.ref) : childElementByDef(inst, defById(need.stanza!));
      const depEl = find();
      if (!depEl && need.ref !== undefined && !inst.def.refs[need.ref]) throw new Error(`${inst.def.id}: ref ${need.ref} がありません`);
      if (depEl) ensure(depEl);
      Object.defineProperty(deps, name, { enumerable: true, get: () => { const at = find(); return at && inst.children.get(at)?.api; } });
    } else {
      deps[name] = need.value;
    }
  }
  return Object.freeze(deps);
}

/** 自分と祖先の active がすべて true か。 */
function isEnabled(inst: Instance): boolean {
  for (let at: Instance | undefined = inst; at; at = at.parent) if (!at.enabled) return false;
  return true;
}

/** 子孫(置いた子、present の子、一覧の行のスタンザ)。 */
function descendants(inst: Instance): Instance[] {
  return [...inst.children.values(), ...inst.attached.values()];
}

/**
 * active を子孫まで揃える(React の Activity と同じく再帰的に止める)。
 * 動かすときは子から(親の connect が子の API を使えるように)、止めるときは親から。
 */
function syncActive(inst: Instance) {
  const on = isEnabled(inst);
  if (!on) deactivate(inst);
  for (const child of descendants(inst)) syncActive(child);
  if (on) activate(inst);
}

/** 振る舞いを動かす:connect を呼び、expose で API を作る。止めると connect の signal が中断され、API は undefined になる。 */
function activate(inst: Instance) {
  if (inst.activation || inst.signal.aborted) return;
  const activation = new AbortController();
  inst.activation = activation;
  const signal = AbortSignal.any([inst.signal, activation.signal]);
  userCode(() => {
    for (const connect of inst.def.connects) {
      connect({
        signal,
        use: handle => useIn(inst, handle, "connect"),
        borrow: (channel, key) => borrow(inst, channel as ChannelValue<Shape>, key, signal) as never,
        unsafeElement: handle => rawOf(handle) as HTMLElement,
      });
    }
    if (inst.def.expose) inst.api = inst.def.expose({ use: handle => useIn(inst, handle, "expose") });
  });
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
    const el = childElementByDef(inst, childDef);
    return (el && inst.children.get(el)?.api) as never;
  }
  if (info.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザ(${info.owner.id})のハンドルを use しています`);
  switch (info.kind) {
    case "state": return inst.states[info.index]!.view as never;
    case "actions": return inst.actions[info.index] as never;
    case "needs": return inst.deps as never;
    case "item": return { get: () => hostItem(inst) } as never;
    case "derive": {
      const cell = inst.derived[info.index]!;
      return Object.freeze({
        get: () => deriveAt(inst, info.index),
        subscribe(listener: (value: object) => void, options?: { signal?: AbortSignal }) {
          if (cell.last === undefined) cell.last = deriveAt(inst, info.index);
          cell.listeners.add(listener);
          const off = () => { cell.listeners.delete(listener); };
          options?.signal?.addEventListener("abort", off, { once: true });
          return off;
        },
      }) as never;
    }
    case "each": return rowsLive(inst, info.index) as never;
    case "ref": {
      const tag = inst.def.refs[info.name]!;
      if (tag === "island") {
        // 島は生の要素を渡す。中はランタイムの外で、外のライブラリが自由に書いてよい
        if (owned(inst.root, "template[data-each]").some(t => (t as HTMLTemplateElement).content.querySelector(`[data-island][data-ref="${info.name}"]`))) {
          throw new Error(`${inst.def.id}: 島 ${info.name} は一覧の行の中にあります。use(rows).ref(key, ${info.name}) で引きます`);
        }
        const el = owned(inst.root, `[data-island][data-ref="${info.name}"]`)[0];
        if (!el) throw new Error(`${inst.def.id}: 島 ${info.name} の要素が見つかりません`);
        return el as never;
      }
      if (tag.startsWith("stanza:")) {
        // スタンザへの参照:いま置かれていて動いているインスタンスの API。一覧の行に付けた ref は use(rows).ref(key, x) で引く
        if (owned(inst.root, "template[data-row-ref]").some(t => t.getAttribute("data-row-ref") === info.name)) {
          throw new Error(`${inst.def.id}: ref ${info.name} は一覧の行に付いています。use(rows).ref(key, ${info.name}) で引きます`);
        }
        const el = childElementByRef(inst, info.name);
        return (el && inst.children.get(el)?.api) as never;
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

// ---- 要素の取っ手 ----

const RAW = Symbol("poetic.stanza.raw");
const handles = new WeakMap<Element, ElementHandle>();

function rawOf(value: unknown): Node | null {
  if (value instanceof Node) return value;
  const raw = (value as { [RAW]?: Element } | null)?.[RAW];
  if (!raw) throw new TypeError("要素の取っ手ではありません");
  return raw;
}

/** 見た目を作らない操作だけを持つ取っ手。属性・テキスト・構造・スタイルには触れない。 */
function handleOf(el: Element): ElementHandle {
  const cached = handles.get(el);
  if (cached) return cached;
  const html = el as HTMLElement;
  const handle: Record<string | symbol, unknown> = {
    [RAW]: el,
    addEventListener(type: string, listener: (event: Event) => void, options: { signal?: AbortSignal }) {
      if (!options?.signal) throw new Error("addEventListener には connect の signal を渡します");
      el.addEventListener(type, listener, options);
    },
    focus: (options?: FocusOptions) => html.focus(options),
    blur: () => html.blur(),
    scrollIntoView: (options?: boolean | ScrollIntoViewOptions) => el.scrollIntoView(options),
    getBoundingClientRect: () => el.getBoundingClientRect(),
    setPointerCapture: (id: number) => el.setPointerCapture(id),
    releasePointerCapture: (id: number) => el.releasePointerCapture(id),
    hasPointerCapture: (id: number) => el.hasPointerCapture(id),
    contains: (other: unknown) => other !== null && el.contains(rawOf(other)),
  };
  const property = (name: string, writable: boolean) => Object.defineProperty(handle, name, {
    enumerable: true,
    get: () => (el as unknown as Record<string, unknown>)[name],
    set: writable ? (value: unknown) => { (el as unknown as Record<string, unknown>)[name] = value; } : undefined,
  });
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    property("value", true);
    property("selectionStart", false);
    property("selectionEnd", false);
    handle.select = () => el.select();
    handle.setSelectionRange = (start: number | null, end: number | null, direction?: "forward" | "backward" | "none") => el.setSelectionRange(start, end, direction);
  }
  if (el instanceof HTMLInputElement) property("checked", true);
  if (el instanceof HTMLSelectElement) property("value", true);
  if (el instanceof HTMLDialogElement) {
    handle.showModal = () => el.showModal();
    handle.close = (returnValue?: string) => el.close(returnValue);
    property("open", false);
  }
  Object.freeze(handle);
  handles.set(el, handle as unknown as ElementHandle);
  return handle as unknown as ElementHandle;
}

/** use(rows):一覧の行の要素と、行の中の ref を引く。 */
function rowsLive(inst: Instance, index: number): RowsLive {
  const container = () => {
    const template = owned(inst.root, `template[data-each="${index}"]`)[0];
    if (!template) throw new Error(`${inst.def.id}: 一覧 ${index} のテンプレートが見つかりません`);
    return template.parentElement!;
  };
  const rowElement = (key: string) => [...container().children].find(el => el.getAttribute("data-key") === key);
  const checkRef = (ref: RefMarker) => {
    if (ref.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザの ref です`);
  };
  return {
    element(key) {
      const el = rowElement(key);
      return el && handleOf(el);
    },
    ref(key: string, ref: RefMarker): never {
      checkRef(ref);
      const row = rowElement(key);
      if (!row) return undefined as never;
      if (ref.tag.startsWith("stanza:")) {
        if (row.getAttribute("data-stanza-ref") !== ref.name) throw new Error(`${inst.def.id}: 一覧の行に ref ${ref.name} は付いていません`);
        return inst.attached.get(row)?.api as never;
      }
      const el = [row, ...row.querySelectorAll(`[data-ref="${ref.name}"]`)]
        .find(e => e.getAttribute("data-ref") === ref.name && ownerElement(e) === inst.root);
      if (el && ref.tag === "island") return el as never;   // 島は生の要素
      return (el && handleOf(el)) as never;
    },
    keyOf(event, ref) {
      if (ref) checkRef(ref);
      const box = container();
      let inRef = !ref;
      for (let el = event.target instanceof Element ? event.target : null; el && el !== box; el = el.parentElement) {
        if (ref && el.getAttribute("data-ref") === ref.name) inRef = true;
        if (el.parentElement === box) {
          const key = el.getAttribute("data-key");
          return key !== null && inRef ? key : undefined;
        }
      }
      return undefined;
    },
  };
}

// ---- 描き直し ----

/** 描き直したら、focus の束縛が true になった要素へフォーカスを移す(描き終えてから)。 */
const pendingFocus: Element[] = [];

/**
 * 状態が変わったら、その場で描き直す。描き直しの最中に変わったら、終わってからもう一度描く。
 * 描き終えてから、変わった状態の subscribe の関数を、最後の値で呼ぶ。
 */
function update(inst: Instance) {
  if (inst.signal.aborted) return;
  if (inst.rendering) { inst.dirty = true; return; }
  inst.rendering = true;
  try {
    let rounds = 0;
    do {
      if (++rounds > 100) throw new Error(`${inst.def.id}: 描き直しの中で状態が変わり続けています`);
      inst.dirty = false;
      runtimeWrite(() => render(inst));
    } while (inst.dirty);
  } finally {
    inst.rendering = false;
  }
  flushFocus();
  if (import.meta.env.DEV) renders[inst.def.id] = (renders[inst.def.id] ?? 0) + 1;
  for (const state of inst.states) if (state.changed) state.notify();
  // 購読された派生の値は、浅く比べて変わったときだけ知らせる
  inst.derived.forEach((cell, index) => {
    if (!cell.listeners.size) return;
    const next = deriveAt(inst, index);
    if (cell.last && shallowEqual(cell.last, next)) return;
    cell.last = next;
    for (const listener of [...cell.listeners]) userCode(() => listener(next));
  });
}

function shallowEqual(a: object, b: object): boolean {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** 一覧と派生の値の出どころの、いまの値。 */
function sourceAt(inst: Instance, source: Source): object {
  if (typeof source === "number") return inst.states[source]!.get();
  if (source === "item") return hostItem(inst);
  return inst.deps ?? {};
}

function deriveAt(inst: Instance, index: number): object {
  const derive = inst.def.derives[index]!;
  return derive.fn(sourceAt(inst, derive.state));
}

function flushFocus() {
  for (const el of pendingFocus.splice(0)) {
    if (el.isConnected && !el.contains(document.activeElement)) (el as HTMLElement).focus();
  }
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
    const template = owned(inst.root, `template[data-each="${index}"]`)[0] as HTMLTemplateElement | undefined;
    // 一覧が「条件 && <X />」の中にあって、いまは置かれていない
    if (!template) { inst.rows[index] = new Map(); return; }
    const items = each.items(sourceAt(inst, each.state));
    const rows = new Map<string, object>();
    for (const item of items) {
      const key = each.key(item);
      if (rows.has(key)) throw new Error(`${inst.def.id}: 一覧のキー ${key} が重複しています`);
      rows.set(key, item);
    }
    inst.rows[index] = rows;
    const container = template.parentElement!;
    // 行がスタンザなら、そのスタンザのテンプレート(<body> の最後)を複製する
    const rowStanza = template.getAttribute("data-row-stanza");
    const source = rowStanza === null ? template : stanzaTemplate(rowStanza);
    const needs = template.getAttribute("data-stanza-needs");
    const rowRef = template.getAttribute("data-row-ref");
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
        el = (source.content.firstElementChild!.cloneNode(true)) as Element;
        el.setAttribute("data-key", key);
        if (needs !== null) el.setAttribute("data-stanza-needs", needs);
        if (rowRef !== null) el.setAttribute("data-stanza-ref", rowRef);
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
      stopInside(inst, el);
      el.remove();
    }
    // 行がスタンザなら(attach)、行ごとにインスタンスを作る。項目が変わったら描き直す
    for (const el of container.children) {
      const key = el.getAttribute("data-key");
      const id = el.getAttribute("data-stanza");
      if (key === null || id === null) continue;
      const child = inst.attached.get(el);
      if (child) { updateIfChanged(child); continue; }
      const childDef = defById(id);
      const started = start(childDef, el, inst.signal, resolveDeps(inst, el), { parent: inst, host: { parent: inst, index, key } });
      inst.attached.set(el, started);
    }
  });
}

const stanzaTemplates = new Map<string, HTMLTemplateElement>();

function stanzaTemplate(id: string): HTMLTemplateElement {
  let template = stanzaTemplates.get(id);
  if (!template) {
    template = [...document.querySelectorAll("template[data-stanza-template]")].find(t => t.getAttribute("data-stanza-template") === id) as HTMLTemplateElement | undefined;
    if (!template) throw new Error(`スタンザ ${id} のテンプレートが見つかりません`);
    stanzaTemplates.set(id, template);
  }
  return template;
}

/** el(とその中)にある、inst が置いたインスタンスを止めて忘れる。 */
function stopInside(inst: Instance, el: Element) {
  for (const [rowEl, child] of inst.attached) {
    if (el.contains(rowEl)) { child.stop(); inst.attached.delete(rowEl); }
  }
  for (const [childEl, child] of inst.children) {
    if (el.contains(childEl)) { child.stop(); inst.children.delete(childEl); }
  }
}

/**
 * 「条件 && <X />」:条件を見て、要素を複製して置く・外す。置いた要素の中に固定で置いたスタンザは、ここで動かす
 * (一覧の行は、続く reconcile が作る)。置いた要素の中の条件も、続けて見る。
 */
function whens(inst: Instance, scope: Element = inst.root) {
  const templates = [...scope.querySelectorAll("template[data-when]")].filter(t => ownerElement(t) === inst.root) as HTMLTemplateElement[];
  for (const template of templates) {
    const next = template.nextElementSibling;
    const shown = next?.hasAttribute("data-when-shown") ? next : null;
    const want = Boolean(valueAt(inst, template, template.getAttribute("data-when")!));
    if (want && !shown) {
      const el = template.content.firstElementChild!.cloneNode(true) as Element;
      template.after(el);
      for (const childEl of [el, ...el.querySelectorAll("[data-stanza]")]) {
        if (!childEl.hasAttribute("data-stanza") || placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key")) continue;
        const childDef = defById(childEl.getAttribute("data-stanza")!);
        inst.children.set(childEl, start(childDef, childEl, inst.signal, resolveDeps(inst, childEl), { parent: inst, active: activeAt(inst, childEl) }));
      }
      whens(inst, el);
    } else if (!want && shown) {
      stopInside(inst, shown);
      shown.remove();
    }
  }
}

/**
 * active と present:条件を見て、子の振る舞いを(子孫まで)動かす・止める、子を DOM ごと置く・外す。
 * 置いた子の差し込み口に自分の中身(children)があれば、その中のスタンザと条件もここで動かす。置いたら true を返す(中身の束縛を描き直す)。
 */
function lifecycle(inst: Instance): boolean {
  let placed = false;
  for (const el of ownedStanzas(inst.root)) {
    const condition = el.getAttribute("data-stanza-active");
    const child = condition === null ? undefined : instances.get(el);
    if (!child) continue;
    const enabled = Boolean(valueAt(inst, el, condition!));
    if (child.enabled === enabled) continue;
    child.enabled = enabled;
    syncActive(child);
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
      inst.children.set(el, start(childDef, el, inst.signal, resolveDeps(inst, el), { parent: inst, active: activeAt(inst, el) }));
      // 差し込み口の中身にある、自分が置いたスタンザと条件
      for (const childEl of el.querySelectorAll("[data-stanza]")) {
        if (placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key") || inst.children.has(childEl)) continue;
        inst.children.set(childEl, start(defById(childEl.getAttribute("data-stanza")!), childEl, inst.signal, resolveDeps(inst, childEl), { parent: inst, active: activeAt(inst, childEl) }));
      }
      whens(inst, el);
      placed = true;
    } else if (!want && current) {
      stopInside(inst, next!);   // 差し込み口の中身に自分が置いたスタンザ
      current.stop();
      next!.remove();
      inst.children.delete(next!);
    }
  }
  return placed;
}

/** 子の根の要素の active の条件(なければ true)。 */
function activeAt(inst: Instance, el: Element): boolean {
  const condition = el.getAttribute("data-stanza-active");
  return condition === null || Boolean(valueAt(inst, el, condition));
}

function hostItem(inst: Instance): object {
  const host = inst.host;
  const item = host && host.parent.rows[host.index]?.get(host.key);
  if (!item) throw new Error(`${inst.def.id}: 一覧の行の項目が見つかりません`);
  return item;
}

/** data-bind / data-on の値の場所(Binding.path)から、いまの値を引く。is(…) / not() の比較も当てる。 */
function valueAt(inst: Instance, el: Element, path: string): unknown {
  const parsed = parsePath(path);
  return applyTest(parsed, rawValueAt(inst, el, parsed.source, parsed.key, path));
}

function rawValueAt(inst: Instance, el: Element, source: string, key: string, path: string): unknown {
  if (source === "n") {
    const dot = key.indexOf(".");
    const value = inst.deps?.[dot < 0 ? key : key.slice(0, dot)];
    return dot < 0 ? value : dig(value, key.slice(dot + 1));
  }
  if (source === "i") return dig(hostItem(inst), key);
  if (source.startsWith("d")) return dig(deriveAt(inst, Number(source.slice(1))), key);
  if (source.startsWith("r")) {
    const row = el.closest("[data-key]");
    const item = row && inst.rows[Number(source.slice(1))]?.get(row.getAttribute("data-key")!);
    if (!item) throw new Error(`${inst.def.id}: 行の項目が見つかりません(${path})`);
    return dig(item, key);
  }
  return dig(inst.states[Number(source)]!.get(), key);
}

function render(inst: Instance) {
  whens(inst);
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
      if (name === "focus") {
        // false から true になったときだけ動かす。最初の描画にある要素は動かさない(新しく複製した行は動かす)
        const want = Boolean(value);
        const before = focused.get(el) ?? (inst.mounted ? false : want);
        focused.set(el, want);
        if (want && !before) pendingFocus.push(el);
        continue;
      }
      const text = attrText(name, value);
      if (text === null) { if (el.hasAttribute(name)) el.removeAttribute(name); }
      else if (el.getAttribute(name) !== text) el.setAttribute(name, text);
    }
  }
  if (lifecycle(inst)) { render(inst); return; }   // 差し込み口の中身を置いたので、その束縛と一覧を描く
  // 親の束縛を受け取っている子は、その値が変わったときだけ描き直す(一覧の行の子は reconcile が見ている)
  for (const child of inst.children.values()) if (boundNeeds(child.root).length) updateIfChanged(child);
}

/** focus の束縛の、前の値。 */
const focused = new WeakMap<Element, boolean>();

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
    runtimeWrite(() => render(inst));   // 確定した状態の値で上書きする
  };
  signal.addEventListener("abort", release, { once: true });   // 振る舞いが止まったら返す
  return {
    set(value) { if (!released) runtimeWrite(() => writeSlot(channel, key, value)); },
    release,
  };
}

/** data-on の操作を、document に付けた 1 つのリスナーで配る。 */
function delegate(signal: AbortSignal) {
  const types = new Set<string>();
  // テンプレートの中も(入れ子のテンプレートまで)見る。最初は行も条件の要素も 1 つもないことがある
  const scan = (source: Document | DocumentFragment) => {
    for (const el of source.querySelectorAll("[data-on]")) {
      for (const entry of el.getAttribute("data-on")!.split(" ")) types.add(entry.split(":")[0]!);
    }
    for (const template of source.querySelectorAll("template")) scan(template.content);
  };
  scan(document);
  for (const type of types) {
    // 泡立たないイベント(focus、blur、mouseenter など)は、document まで上がってこないので捕獲で受ける
    const capture = NON_BUBBLING.has(type);
    document.addEventListener(type, event => {
      for (let el = event.target as Element | null; el; el = el.parentElement) {
        const entry = el.getAttribute("data-on")?.split(" ").find(e => e.startsWith(type + ":"));
        if (!entry) continue;
        const owner = ownerElement(el);
        const inst = owner && instances.get(owner);
        if (!inst) return;
        const spec = entry.slice(type.length + 1);
        const at = spec.indexOf("=");   // 引数の束縛の場所にも "=" が入りうる(is(…))ので、最初の "=" で分ける
        const [name, arg] = at < 0 ? [spec, undefined] : [spec.slice(0, at), spec.slice(at + 1)];
        const action = operation(inst, name);
        if (arg) action(valueAt(inst, el, arg));
        else action();
        return;
      }
    }, { signal, capture });
  }
}

const NON_BUBBLING = new Set(["focus", "blur", "mouseenter", "mouseleave", "pointerenter", "pointerleave", "load", "error", "scroll", "toggle", "invalid"]);

// ---- 開発時の見張り ----
// DOM を書いてよいのはランタイムの描き直しだけ。それ以外の変化(connect の中で属性やテキストを書くなど)を見つけて知らせ、
// スタンザごとに数える(window.__stanza.violations)。本番の束には入らない。

let observer: MutationObserver | null = null;
/** ランタイムが書いている最中の深さ。0 のときの変化は、ランタイム以外のもの */
let depth = 0;
const violations: Record<string, number> = {};
/** スタンザごとの描き直しの回数(開発時だけ) */
const renders: Record<string, number> = {};

function watch(signal: AbortSignal) {
  observer = new MutationObserver(report);
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  (globalThis as { __stanza?: unknown }).__stanza = { violations, renders };
  signal.addEventListener("abort", () => { observer?.disconnect(); observer = null; }, { once: true });
}

/** ランタイムが DOM を書く区間。前にたまった変化はランタイム以外のものとして知らせ、区間の中の変化は捨てる。 */
function runtimeWrite<T>(fn: () => T): T {
  if (!observer) return fn();
  if (depth++ === 0) report(observer.takeRecords());
  try { return fn(); }
  finally { if (--depth === 0) observer?.takeRecords(); }
}

/** 書き手のコード(connect、expose、subscribe)を呼ぶ区間。描き直しの中から呼んでも、ここでの変化は見張る。 */
function userCode<T>(fn: () => T): T {
  if (!observer || depth === 0) return fn();
  observer.takeRecords();   // ここまではランタイムの変化
  const saved = depth;
  depth = 0;
  try { return fn(); }
  finally { if (observer) report(observer.takeRecords()); depth = saved; }
}

function report(records: MutationRecord[]) {
  for (const record of records) {
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (!target || target.closest("head")) continue;   // 開発サーバーが足すスタイルなど
    if (target.closest("[data-island]")) continue;   // 島の中はランタイムの外(外のライブラリや contenteditable が書く)
    // <dialog> と <details> の open は、ブラウザ(showModal や利用者の操作)が書く
    if (record.type === "attributes" && record.attributeName === "open" && (target.localName === "dialog" || target.localName === "details")) continue;
    if (record.type === "childList" && [...record.addedNodes, ...record.removedNodes].every(node => node.nodeName === "VITE-ERROR-OVERLAY")) continue;
    const id = target.closest("[data-stanza]")?.getAttribute("data-stanza") ?? "(スタンザの外)";
    violations[id] = (violations[id] ?? 0) + 1;
    const what = record.type === "attributes" ? `属性 ${record.attributeName}` : record.type === "characterData" ? "テキスト" : "子要素";
    console.error(`[stanza] ${id}: 描き直し以外で DOM が変わりました(${what})`, target);
  }
}
