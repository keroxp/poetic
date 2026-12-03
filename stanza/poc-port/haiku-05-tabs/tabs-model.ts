// タブの状態遷移。DOM・localStorage・時刻に一切触れない純粋関数だけを置く。
// UI(main.ts)はこれを呼んで新しい状態を受け取り、render() するだけになる。
// 判断のロジックがここに集まるので、node --test で DOM なしに検証できる。

export interface TabsState {
  /** 開いている文書 ID の並び */
  readonly tabs: readonly string[];
  /** 選択中の文書 ID */
  readonly active: string | null;
  /** プレビュー中(仮に開いている)の文書 ID。次に別の文書をプレビューすると置き換わる。 */
  readonly preview: string | null;
}

export const emptyTabs = (): TabsState => ({ tabs: [], active: null, preview: null });

/**
 * 文書を開く。
 * - 既に開いていれば選ぶだけ(pin が true ならプレビューを固定する)。
 * - プレビューで開くと、既存のプレビュータブを同じ位置で置き換える。
 * - 固定で開くと、選択中のタブの右に追加する。
 */
export function open(state: TabsState, id: string, { pin = false } = {}): TabsState {
  if (state.tabs.includes(id)) {
    const preview = pin && state.preview === id ? null : state.preview;
    // 何も変わらないなら同じ値を返す。UI は「同じ値なら描画しない」ので、無駄な作り直しが起きない。
    if (state.active === id && preview === state.preview) return state;
    return { ...state, active: id, preview };
  }
  if (!pin && state.preview) {
    const tabs = state.tabs.map(tab => tab === state.preview ? id : tab);
    return { tabs, active: id, preview: id };
  }
  const at = state.active ? state.tabs.indexOf(state.active) + 1 : state.tabs.length;
  const tabs = [...state.tabs.slice(0, at), id, ...state.tabs.slice(at)];
  return { tabs, active: id, preview: pin ? state.preview : id };
}

/** プレビュータブを固定する。 */
export function pin(state: TabsState, id: string): TabsState {
  return state.preview === id ? { ...state, preview: null } : state;
}

/** タブを閉じる。選択中のタブを閉じたら、右隣(なければ左隣)を選ぶ。 */
export function close(state: TabsState, id: string): TabsState {
  const index = state.tabs.indexOf(id);
  if (index < 0) return state;
  const tabs = state.tabs.filter(tab => tab !== id);
  const active = state.active === id ? tabs[index] ?? tabs[index - 1] ?? null : state.active;
  return { tabs, active, preview: state.preview === id ? null : state.preview };
}

/** タブを to の位置へ移す。to は移す前の並びでの挿入位置(0 〜 tabs.length)。 */
export function move(state: TabsState, id: string, to: number): TabsState {
  const from = state.tabs.indexOf(id);
  if (from < 0 || to === from || to === from + 1) return state; // 自分の前後へのドロップは何もしない
  const tabs = state.tabs.filter(tab => tab !== id);
  tabs.splice(to > from ? to - 1 : to, 0, id);
  return { ...state, tabs };
}

/** Alt+数字: 1〜8 は n 番目、9 は最後のタブ。該当がなければ状態を変えない。 */
export function selectByDigit(state: TabsState, digit: number): TabsState {
  const id = digit === 9 ? state.tabs.at(-1) : state.tabs[digit - 1];
  return id ? { ...state, active: id } : state;
}

/** 保存したデータから復元する。形が分からない値を受け取り、壊れた値や重複は捨てる。 */
export function restore(value: unknown): TabsState {
  if (typeof value !== "object" || value === null) return emptyTabs();
  const saved = value as { tabs?: unknown; active?: unknown; preview?: unknown };
  if (!Array.isArray(saved.tabs)) return emptyTabs();
  const tabs = [...new Set(saved.tabs.filter((tab): tab is string => typeof tab === "string"))];
  const has = (id: unknown): id is string => typeof id === "string" && tabs.includes(id);
  const active = has(saved.active) ? saved.active : tabs[0] ?? null;
  const preview = has(saved.preview) ? saved.preview : null;
  return { tabs, active, preview };
}

// ---- 文書 ----

export interface Document {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

export const documents: readonly Document[] = [
  { id: "spring", title: "春", text: "春はあけぼの。やうやう白くなりゆく山ぎは、すこしあかりて、紫だちたる雲のほそくたなびきたる。" },
  { id: "summer", title: "夏", text: "夏は夜。月のころはさらなり。やみもなほ、蛍の多く飛びちがひたる。" },
  { id: "autumn", title: "秋", text: "秋は夕暮れ。夕日のさして山の端いと近うなりたるに、烏の寝どころへ行くとて、三つ四つ、二つ三つなど飛びいそぐさへあはれなり。" },
  { id: "winter", title: "冬", text: "冬はつとめて。雪の降りたるは言ふべきにもあらず、霜のいと白きも、またさらでもいと寒きに、火など急ぎおこして、炭もて渡るもいとつきづきし。" },
];

export const documentOf = (id: string): Document | undefined => documents.find(doc => doc.id === id);

// ---- スタンザの状態(タブの状態と、ドラッグの一時的な状態) ----
// タブの状態(tabs)だけを保存する。drag は画面の一時的な状態で、保存もチャネルへの書き出しもしない。

export interface Drag {
  /** ドラッグしているタブの ID */
  readonly id: string;
  /** ブラウザがドラッグの絵を撮ったあとに true にする。true になるまでは見た目を変えない */
  readonly lifted: boolean;
  /** 重ねている別のタブの ID(自分自身は含めない) */
  readonly over: string | null;
  /** 重ねているタブの右半分か */
  readonly after: boolean;
}

export interface UiState {
  readonly tabs: TabsState;
  readonly drag: Drag | null;
}

export const initial: UiState = { tabs: emptyTabs(), drag: null };

/** tabs の遷移の結果を UiState に戻す。変わらなければ同じ UiState を返す。 */
const onTabs = (st: UiState, next: TabsState): UiState => (next === st.tabs ? st : { ...st, tabs: next });

export const actions = {
  restore: (st: UiState, saved: unknown): UiState => onTabs(st, restore(saved)),
  open: (st: UiState, id: string): UiState => onTabs(st, open(st.tabs, id)),
  openPinned: (st: UiState, id: string): UiState => onTabs(st, open(st.tabs, id, { pin: true })),
  pin: (st: UiState, id: string): UiState => onTabs(st, pin(st.tabs, id)),
  close: (st: UiState, id: string): UiState => onTabs(st, close(st.tabs, id)),
  selectByDigit: (st: UiState, digit: number): UiState => onTabs(st, selectByDigit(st.tabs, digit)),
  startDrag: (st: UiState, id: string): UiState => ({ ...st, drag: { id, lifted: false, over: null, after: false } }),
  lift: (st: UiState): UiState => (st.drag && !st.drag.lifted ? { ...st, drag: { ...st.drag, lifted: true } } : st),
  dragOver: (st: UiState, id: string | null, after: boolean): UiState => {
    const drag = st.drag;
    if (!drag) return st;
    const over = id === drag.id ? null : id;
    const side = over === null ? false : after;
    if (drag.over === over && drag.after === side) return st;
    return { ...st, drag: { ...drag, over, after: side } };
  },
  endDrag: (st: UiState): UiState => (st.drag ? { ...st, drag: null } : st),
  /** ドラッグしているタブを、target の前(after が false)か後ろ(true)へ移し、ドラッグを終える */
  drop: (st: UiState, target: string, after: boolean): UiState => {
    const drag = st.drag;
    if (!drag) return st;
    const index = st.tabs.tabs.indexOf(target) + (after ? 1 : 0);
    return { tabs: move(st.tabs, drag.id, index), drag: null };
  },
};

/** 画面に写す派生値。 */
export const view = (st: UiState) => {
  const doc = st.tabs.active ? documentOf(st.tabs.active) : undefined;
  return {
    barHidden: st.tabs.tabs.length === 0,
    empty: !doc,
    text: doc?.text ?? "左の一覧から文書を開いてください。",
  };
};

/** 文書一覧の行。選択中の文書に印を付ける。 */
export const docRows = (st: UiState) => documents.map(doc => ({
  id: doc.id,
  title: doc.title,
  current: st.tabs.active === doc.id,
}));

/** タブバーの行。ドラッグの見た目(持ち上げ、重ねた位置の印)もここで決める。 */
export const tabRows = (st: UiState) => st.tabs.tabs.map(id => {
  const title = documentOf(id)?.title ?? id;
  const drag = st.drag;
  return {
    id,
    title,
    closeLabel: `${title}を閉じる`,
    selected: st.tabs.active === id,
    preview: st.tabs.preview === id,
    dragging: drag !== null && drag.id === id && drag.lifted,
    drop: drag !== null && drag.over === id ? (drag.after ? "after" : "before") : "none",
  };
});
