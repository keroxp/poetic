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
