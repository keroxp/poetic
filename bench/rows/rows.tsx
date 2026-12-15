// 計測:一覧に行を一度に足すときの「置く固定費」(registerSubtree)を、素の DOM の書き方と比べる。
// - poetic   :Poetic のスタンザ。行を複製し、registerSubtree で束縛を探して表に足し、値を当てる
// - 素・位置  :同じ行のマークアップを複製し、決まった位置(子の番号)に値を書く。コンパイル時に位置を知る方式(Solid / Svelte)の下限
// - 素・探索  :「素・位置」に、registerSubtree と同じ探索(querySelectorAll、closest 2 回、data-bind の分解、parsePath)を足したもの
// 素・探索 − 素・位置 が「探して解く」費用、poetic − 素・探索 が「表と索引に足す」費用とその他の上乗せ、の目安になる。
// parsePath は文字列ごとに覚えるので、「解く」費用は最初の 1 回だけで、ほとんどは探す費用になる。
// 時間は操作を呼んでから戻るまで(同期の JS と DOM の操作)。その後のレイアウトと描画は含まない。

import { createRoot, defineEach, defineInitial, defineState, html, type Props, type StanzaDefinition } from "poetic";
import { parsePath } from "../../src/define.ts";

interface Item { id: string; title: string; meta: string; done: boolean }

let generation = 0;
/** n 件の項目。呼ぶたびに新しいキーになる(すべての行を作り直させる) */
function makeItems(n: number): Item[] {
  const g = ++generation;
  return Array.from({ length: n }, (_, i) => ({ id: `g${g}-${i}`, title: `項目 ${i}`, meta: `#${i % 97}`, done: i % 3 === 0 }));
}
/** 同じキーのまま、表示する文字だけを変える */
const retitle = (items: readonly Item[]): Item[] => items.map(item => ({ ...item, title: `${item.title}′` }));

interface Api { set(items: Item[]): void }
type Shape = "plain" | "rich" | "stanza";

/** 束縛 1 つの行:<li>{title}</li> */
function plainList(api: { current?: Api }) {
  return (): StanzaDefinition => {
    const [state, actions] = defineState({ items: [] as Item[] }, { set: (_st, items: Item[]) => ({ items }) });
    const rows = defineEach(state, st => st.items, item => item.id);
    return {
      view: html(<ul class="list">{rows.map(row => <li>{row.bind.title}</li>)}</ul>),
      connect: ({ use }) => { api.current = use(actions); },
    };
  };
}

/** よくある行:属性 2 つ(うち 1 つは状態と比べる)、初期値 1 つ、テキスト 2 つ、引数つきのイベント 1 つ */
function richList(api: { current?: Api }) {
  return (): StanzaDefinition => {
    const [state, actions] = defineState({ items: [] as Item[], current: "" }, {
      set: (st, items: Item[]) => ({ ...st, items }),
      pick: (st, current: string) => ({ ...st, current }),
    });
    const rows = defineEach(state, st => st.items, item => item.id);
    const done = defineInitial(rows, item => item.done);
    return {
      view: html(
        <ul class="list">
          {rows.map(row => (
            <li class="row" data-done={row.bind.done} data-active={row.bind.id.is(state.bind.current)}>
              <input type="checkbox" checked={done} />
              <span class="title">{row.bind.title}</span>
              <span class="meta">{row.bind.meta}</span>
              <button type="button" onClick={actions.pick.with(row.bind.id)}>選ぶ</button>
            </li>
          ))}
        </ul>
      ),
      connect: ({ use }) => { api.current = use(actions); },
    };
  };
}

/** 行がスタンザの一覧:行ごとにインスタンスができ、props(テキスト 2 つ、属性 1 つ)と自前の状態(数)を持つ */
const ItemRow = (props: Props<{ title: string; meta: string; done: boolean }>): StanzaDefinition => {
  const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
  return {
    view: html(
      <li class="row" data-done={props.bind.done}>
        <span class="title">{props.bind.title}</span>
        <span class="meta">{props.bind.meta}</span>
        <output>{state.bind.n}</output>
        <button type="button" onClick={actions.inc}>+</button>
      </li>
    ),
  };
};
function stanzaList(api: { current?: Api }) {
  return (): StanzaDefinition => {
    const [state, actions] = defineState({ items: [] as Item[] }, { set: (_st, items: Item[]) => ({ items }) });
    const rows = defineEach(state, st => st.items, item => item.id);
    return {
      view: html(<ul class="list">{rows.map(row => <ItemRow title={row.bind.title} meta={row.bind.meta} done={row.bind.done} />)}</ul>),
      connect: ({ use }) => { api.current = use(actions); },
    };
  };
}

// ---- 素の DOM ----

/** 素の書き方の一覧。行の雛形は、Poetic が描いた行をそのまま使う(DOM の大きさと属性を揃える) */
class Vanilla {
  readonly list: HTMLUListElement;
  readonly shape: Shape;
  readonly template: Element;
  readonly byKey = new Map<string, Element>();
  /** 行ごとに最後に書いた項目。同じ項目なら書き直さない(Poetic の一覧も同じく飛ばす) */
  readonly last = new Map<string, Item>();
  readonly search: boolean;
  constructor(place: Element, shape: Shape, template: Element, search: boolean) {
    this.list = place.appendChild(document.createElement("ul"));
    this.shape = shape;
    this.template = template;
    this.search = search;
  }
  clear() {
    this.list.textContent = "";
    this.byKey.clear();
    this.last.clear();
  }
  /** 行をキーで揃える。新しいキーの行だけ複製し、なくなったキーの行を外す */
  set(items: readonly Item[]) {
    const keep = new Set<string>();
    for (const item of items) {
      keep.add(item.id);
      let el = this.byKey.get(item.id);
      if (!el) {
        el = this.template.cloneNode(true) as Element;
        el.setAttribute("data-key", item.id);
        this.list.append(el);
        this.byKey.set(item.id, el);
        if (this.search) discover(el);
        this.fill(el, item, true);
      } else if (this.last.get(item.id) !== item) this.fill(el, item, false);
      this.last.set(item.id, item);
    }
    if (keep.size !== this.byKey.size) {
      for (const [key, el] of this.byKey) if (!keep.has(key)) { el.remove(); this.byKey.delete(key); this.last.delete(key); }
    }
  }
  /** 決まった位置に値を書く */
  fill(el: Element, item: Item, created: boolean) {
    if (this.shape === "plain") { el.textContent = item.title; return; }
    if (this.shape === "stanza") {
      el.setAttribute("data-done", String(item.done));
      const [title, meta, count] = el.children as unknown as [Element, Element, Element];
      title.textContent = item.title;
      meta.textContent = item.meta;
      if (created) count.textContent = "0";
      return;
    }
    el.setAttribute("data-done", String(item.done));
    el.setAttribute("data-active", "false");
    const [box, title, meta] = el.children as unknown as [HTMLInputElement, Element, Element];
    if (created) { box.toggleAttribute("checked", item.done); box.checked = item.done; }
    title.textContent = item.title;
    meta.textContent = item.meta;
  }
}

const SELECTOR = "[data-bind],[data-init],[data-key],[data-when-shown],[data-stanza],template[data-when],template[data-stanza-when]";
/** registerSubtree と同じ探し方と解き方(表と索引には足さない)。結果は捨てずに数えて、最適化で消されないようにする */
let sink = 0;
function discover(scope: Element) {
  const all = [...(scope.matches(SELECTOR) ? [scope] : []), ...scope.querySelectorAll(SELECTOR)];
  for (const el of all) {
    if (el.closest("[data-stanza], [data-slot]")) sink++;
    if (el.parentElement?.closest("[data-island]")) sink++;
    const bind = el.getAttribute("data-bind");
    if (bind === null) continue;
    for (const entry of bind.split(" ")) {
      const separator = entry.indexOf(":");
      if (separator < 0) continue;
      sink += decodeURIComponent(entry.slice(0, separator)).length;
      const parsed = parsePath(entry.slice(separator + 1));
      if (parsed.test?.bind !== undefined) parsePath(parsed.test.bind);
      sink += parsed.source.length;
    }
  }
}

// ---- 計測 ----

type Op = "create" | "append" | "replace" | "update";
interface Case { shape: Shape; op: Op; n: number; base: number }
interface Target { name: string; set(items: Item[]): void; reset(): void }
export interface Result { shape: Shape; op: Op; n: number; base: number; target: string; median: number; min: number; samples: number[] }

/** 1 つの場合を、前準備(base 件を置く)→ 計測 → 片付け、で repeat 回まわす */
async function measure(target: Target, c: Case, repeat: number): Promise<Omit<Result, keyof Case | "target">> {
  const samples: number[] = [];
  for (let i = 0; i <= repeat; i++) {   // 最初の 1 回は温め
    target.reset();
    let items = c.base ? makeItems(c.base) : [];
    target.set(items);
    let next: Item[];
    if (c.op === "create") next = makeItems(c.n);
    else if (c.op === "append") next = [...items, ...makeItems(c.n)];
    else if (c.op === "replace") next = makeItems(c.n);
    else next = retitle(items);
    await new Promise(resolve => setTimeout(resolve, 0));
    const start = performance.now();
    target.set(next);
    const ms = performance.now() - start;
    if (i > 0) samples.push(ms);
    items = next;
  }
  target.reset();
  const sorted = [...samples].sort((a, b) => a - b);
  return { median: sorted[Math.floor(sorted.length / 2)]!, min: sorted[0]!, samples };
}

const CASES: Case[] = [
  { shape: "plain", op: "create", n: 1000, base: 0 },
  { shape: "plain", op: "create", n: 10000, base: 0 },
  { shape: "rich", op: "create", n: 1000, base: 0 },
  { shape: "rich", op: "create", n: 10000, base: 0 },
  { shape: "rich", op: "append", n: 1000, base: 10000 },
  { shape: "rich", op: "replace", n: 10000, base: 10000 },
  { shape: "rich", op: "update", n: 10000, base: 10000 },
  { shape: "stanza", op: "create", n: 1000, base: 0 },
  { shape: "stanza", op: "create", n: 10000, base: 0 },
  { shape: "stanza", op: "update", n: 10000, base: 10000 },
];

/** すべての場合を測る。場合ごとに、素・位置 → 素・探索 → Poetic の順に測る */
export async function runAll(place: Element, onResult: (r: Result) => void, repeat = 7): Promise<Result[]> {
  const results: Result[] = [];
  const root = createRoot();
  const only = new URLSearchParams(location.search).get("shape");
  for (const shape of ["plain", "rich", "stanza"] as const) {
    if (only && only !== shape) continue;
    const api: { current?: Api } = {};
    const host = place.appendChild(document.createElement("div"));
    const mounted = root.mount(shape === "plain" ? plainList(api) : shape === "rich" ? richList(api) : stanzaList(api), host);
    // 素の雛形:Poetic が描いた 1 行(キーだけ外す)
    api.current!.set(makeItems(1));
    const template = host.querySelector("li")!.cloneNode(true) as Element;
    template.removeAttribute("data-key");
    api.current!.set([]);
    const plainPlace = place.appendChild(document.createElement("div"));
    const vanillaAt = new Vanilla(plainPlace, shape, template, false);
    const vanillaSearch = new Vanilla(plainPlace, shape, template, true);
    const targets: Target[] = [
      { name: "素・位置", set: items => vanillaAt.set(items), reset: () => vanillaAt.clear() },
      { name: "素・探索", set: items => vanillaSearch.set(items), reset: () => vanillaSearch.clear() },
      { name: "poetic", set: items => api.current!.set(items), reset: () => api.current!.set([]) },
    ];
    for (const c of CASES.filter(c => c.shape === shape)) {
      for (const target of targets) {
        const r: Result = { ...c, target: target.name, ...(await measure(target, c, c.n + c.base >= 10000 ? Math.max(3, repeat - 2) : repeat)) };
        results.push(r);
        onResult(r);
      }
    }
    mounted.stop();
    host.remove();
    plainPlace.remove();
  }
  void sink;
  return results;
}
