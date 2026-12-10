// 分割したコードエディタ(CodeMirror)の状態。本文そのものはエディタ(島)が持ち、ここには確定した本文と、
// エディタから読んだ結果(文字数、カーソルの位置、見出し)だけを置く。DOM も CodeMirror も知らない。

/** エディタから読んだ結果。本文が変わるか、選択が動くたびに入れ直す */
export interface Stats {
  chars: number;
  lines: number;
  line: number;
  col: number;
  /** 保存した本文と違うか */
  dirty: boolean;
  /** `#` で始まる行。アウトラインに出す */
  headings: Heading[];
}

export interface Heading {
  line: number;
  depth: number;
  text: string;
}

export interface Pane {
  id: string;
  title: string;
  /** 保存した本文。エディタはここから始まり、保存のときにここへ書く */
  saved: string;
  /** 状態からエディタへ本文を入れ直すときに増やす(戻す、差し替える)。エディタは前と違えば入れ直す */
  revision: number;
  stats: Stats;
}

/** 外からエディタに送る命令。エディタは seq が前と違い、target が自分のときだけ動く */
export type Command =
  | { seq: number; target: string; name: "bold" | "heading" | "undo" }
  | { seq: number; target: string; name: "jump"; line: number };

export type CommandName = "bold" | "heading" | "undo";

export interface EditorsState {
  panes: Pane[];
  /** アクティブなエディタ。ステータスバー・アウトライン・書式バーが共有する */
  activeId: string;
  readOnly: boolean;
  command: Command | null;
  /** 条件(present)で置く下書きのエディタを置いているか */
  scratchOpen: boolean;
  nextId: number;
}

const emptyStats: Stats = { chars: 0, lines: 1, line: 1, col: 1, dirty: false, headings: [] };

const pane = (id: string, title: string, saved: string): Pane => ({ id, title, saved, revision: 0, stats: emptyStats });

export const initial: EditorsState = {
  panes: [
    pane("a", "notes.md", "# 覚え書き\n\n本文は CodeMirror(島)が持つ。\n状態に入るのは、文字数・位置・見出しと、保存した本文だけ。\n\n## 次にやること\n\n- 分割して並べ替える\n- 書式バーで太字にする\n"),
    pane("b", "draft.md", "# 下書き\n\nCtrl/⌘+S で保存、Ctrl/⌘+B で太字。\n\n## 見出し 2\n\n### 見出し 3\n"),
  ],
  activeId: "a",
  readOnly: false,
  command: null,
  scratchOpen: false,
  nextId: 1,
};

const mapPane = (st: EditorsState, id: string, fn: (p: Pane) => Pane): EditorsState => {
  let changed = false;
  const panes = st.panes.map(p => {
    if (p.id !== id) return p;
    const next = fn(p);
    if (next !== p) changed = true;
    return next;
  });
  return changed ? { ...st, panes } : st;
};

const sameHeadings = (a: Heading[], b: Heading[]) =>
  a.length === b.length && a.every((h, i) => h.line === b[i]!.line && h.depth === b[i]!.depth && h.text === b[i]!.text);

/** 本文から見出しを拾う(エディタの connect が、本文が変わったときに呼ぶ) */
export function headingsOf(text: string): Heading[] {
  const out: Heading[] = [];
  text.split("\n").forEach((line, i) => {
    const m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) out.push({ line: i + 1, depth: m[1]!.length, text: m[2]! });
  });
  return out;
}

export const actions = {
  focus: (st: EditorsState, id: string): EditorsState => (st.activeId === id ? st : { ...st, activeId: id }),

  /** エディタから読んだ結果を入れる。見出しが同じなら前の配列を残す(アウトラインの一覧を描き直さない) */
  report: (st: EditorsState, { id, stats }: { id: string; stats: Stats }): EditorsState =>
    mapPane(st, id, p => {
      const s = p.stats;
      const headings = sameHeadings(s.headings, stats.headings) ? s.headings : stats.headings;
      if (s.chars === stats.chars && s.lines === stats.lines && s.line === stats.line && s.col === stats.col && s.dirty === stats.dirty && headings === s.headings) return p;
      return { ...p, stats: { ...stats, headings } };
    }),

  /** 保存:エディタが読んだ本文を、保存した本文にする */
  commit: (st: EditorsState, { id, text }: { id: string; text: string }): EditorsState =>
    mapPane(st, id, p => (p.saved === text && !p.stats.dirty ? p : { ...p, saved: text, stats: { ...p.stats, dirty: false } })),

  /** 保存した本文に戻す。エディタは revision の変化を見て入れ直す */
  revert: (st: EditorsState, id: string): EditorsState => mapPane(st, id, p => ({ ...p, revision: p.revision + 1 })),

  /** 外から本文を差し替える(テンプレートを入れる)。保存した本文も差し替える */
  replace: (st: EditorsState, { id, text }: { id: string; text: string }): EditorsState =>
    mapPane(st, id, p => ({ ...p, saved: text, revision: p.revision + 1 })),

  toggleReadOnly: (st: EditorsState): EditorsState => ({ ...st, readOnly: !st.readOnly }),

  /** アクティブなエディタに命令を送る */
  run: (st: EditorsState, { name }: { name: CommandName }): EditorsState =>
    ({ ...st, command: { seq: (st.command?.seq ?? 0) + 1, target: st.activeId, name } }),

  /** アクティブなエディタの行へ移る(アウトラインから) */
  jump: (st: EditorsState, line: number): EditorsState =>
    ({ ...st, command: { seq: (st.command?.seq ?? 0) + 1, target: st.activeId, name: "jump", line } }),

  split: (st: EditorsState): EditorsState => {
    const id = `n${st.nextId}`;
    return { ...st, panes: [...st.panes, pane(id, `untitled-${st.nextId}.md`, "")], activeId: id, nextId: st.nextId + 1 };
  },

  close: (st: EditorsState, id: string): EditorsState => {
    if (st.panes.length <= 1) return st;
    const i = st.panes.findIndex(p => p.id === id);
    if (i < 0) return st;
    const panes = st.panes.filter(p => p.id !== id);
    const activeId = st.activeId === id ? panes[Math.min(i, panes.length - 1)]!.id : st.activeId;
    return { ...st, panes, activeId };
  },

  /** 左へ移す(一覧の並べ替え。行の要素ごと動く) */
  moveLeft: (st: EditorsState, id: string): EditorsState => {
    const i = st.panes.findIndex(p => p.id === id);
    if (i <= 0) return st;
    const panes = [...st.panes];
    [panes[i - 1], panes[i]] = [panes[i]!, panes[i - 1]!];
    return { ...st, panes };
  },

  toggleScratch: (st: EditorsState): EditorsState => ({ ...st, scratchOpen: !st.scratchOpen }),
};

/** 一覧の行の項目。行に写す値をすべて入れる */
export const rows = (st: EditorsState) => st.panes.map(p => ({
  id: p.id,
  title: p.title,
  saved: p.saved,
  revision: p.revision,
  dirty: p.stats.dirty,
  current: p.id === st.activeId,
  first: p.id === st.panes[0]!.id,
  only: st.panes.length === 1,
}));

export const activePane = (st: EditorsState): Pane => st.panes.find(p => p.id === st.activeId) ?? st.panes[0]!;

export const status = (st: EditorsState) => {
  const p = activePane(st);
  const s = p.stats;
  return {
    title: p.title,
    position: `${s.line} 行 ${s.col} 列`,
    size: `${s.lines} 行・${s.chars} 文字`,
    state: s.dirty ? "未保存" : "保存済み",
    mode: st.readOnly ? "読み取り専用" : "編集",
    panes: `${st.panes.length} 枚`,
  };
};
