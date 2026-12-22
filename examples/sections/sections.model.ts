// セクション付きの作業の一覧の、状態と状態遷移関数。DOM を知らない純粋な関数だけを置く。
// 状態は入れ子のまま持つ(セクション → 作業 → タグ)。画面も同じ入れ子の一覧で描く。

export interface Tag { id: string; label: string }
export interface Task { id: string; title: string; done: boolean; tags: Tag[] }
export interface Section { id: string; title: string; open: boolean; tasks: Task[] }

export interface BoardState {
  sections: Section[];
  /** 選んでいる作業の ID(作業の ID は一覧全体で一意)。選んでいなければ "" */
  current: string;
  /** 強調しているタグ。なければ "" */
  tag: string;
  nextId: number;
}

/** セクションの行に反映する値。数えた値はセクションごとに覚え、変わっていないセクションの行は書き直さない */
export interface SectionRow extends Section { count: string }

const tags = (...labels: string[]): Tag[] => labels.map(label => ({ id: label, label }));

export const initial: BoardState = {
  sections: [
    { id: "todo", title: "これから", open: true, tasks: [
      { id: "1", title: "見積もりを出す", done: false, tags: tags("営業") },
      { id: "2", title: "議事録をまとめる", done: false, tags: tags("会議", "共有") },
      { id: "3", title: "テストを足す", done: false, tags: tags("開発") },
    ] },
    { id: "doing", title: "進行中", open: true, tasks: [
      { id: "4", title: "一覧の入れ子を書く", done: false, tags: tags("開発", "設計") },
      { id: "5", title: "レビューに返事する", done: true, tags: tags("開発") },
    ] },
    { id: "done", title: "終わったもの", open: false, tasks: [
      { id: "6", title: "環境を作る", done: true, tags: tags("開発") },
    ] },
  ],
  current: "",
  tag: "",
  nextId: 7,
};

const rowCache = new WeakMap<Section, SectionRow>();
/** 一覧の項目。同じセクションには同じ行の値を返す(項目が同じなら、その行も内側の一覧も再描画しない) */
export function rows(state: BoardState): SectionRow[] {
  return state.sections.map(section => {
    let row = rowCache.get(section);
    if (!row) {
      const done = section.tasks.filter(task => task.done).length;
      rowCache.set(section, row = { ...section, count: `${done} / ${section.tasks.length}` });
    }
    return row;
  });
}

/** セクション id を fn で置き換える */
function mapSection(state: BoardState, id: string, fn: (section: Section) => Section): BoardState {
  return { ...state, sections: state.sections.map(section => section.id === id ? fn(section) : section) };
}

function sectionOf(state: BoardState, task: string): Section | undefined {
  return state.sections.find(section => section.tasks.some(t => t.id === task));
}

export const actions = {
  toggleOpen: (state: BoardState, section: string): BoardState => mapSection(state, section, s => ({ ...s, open: !s.open })),
  select: (state: BoardState, task: string): BoardState => ({ ...state, current: task }),
  pickTag: (state: BoardState, tag: string): BoardState => ({ ...state, tag: state.tag === tag ? "" : tag }),
  toggleDone: (state: BoardState, task: string): BoardState => {
    const section = sectionOf(state, task);
    if (!section) return state;
    return mapSection(state, section.id, s => ({ ...s, tasks: s.tasks.map(t => t.id === task ? { ...t, done: !t.done } : t) }));
  },
  add: (state: BoardState, section: string): BoardState => {
    const id = String(state.nextId);
    const next = mapSection(state, section, s => ({ ...s, open: true, tasks: [...s.tasks, { id, title: `新しい作業 ${id}`, done: false, tags: [] }] }));
    return { ...next, current: id, nextId: state.nextId + 1 };
  },
  /** セクションの中で 1 つ上か下へ動かす(同じ要素のまま動く) */
  move: (state: BoardState, at: { task: string; by: -1 | 1 }): BoardState => {
    const section = sectionOf(state, at.task);
    if (!section) return state;
    const from = section.tasks.findIndex(t => t.id === at.task);
    const to = from + at.by;
    if (to < 0 || to >= section.tasks.length) return state;
    const tasks = [...section.tasks];
    [tasks[from], tasks[to]] = [tasks[to]!, tasks[from]!];
    return mapSection(state, section.id, s => ({ ...s, tasks }));
  },
  /** 次のセクションへ送る(最後のセクションからは最初へ)。別の行の中の一覧へ移るので、要素は作り直される */
  sendNext: (state: BoardState, at: { section: string; task: string }): BoardState => {
    const index = state.sections.findIndex(s => s.id === at.section);
    const task = state.sections[index]?.tasks.find(t => t.id === at.task);
    if (!task) return state;
    const target = state.sections[(index + 1) % state.sections.length]!;
    if (target.id === at.section) return state;
    const removed = mapSection(state, at.section, s => ({ ...s, tasks: s.tasks.filter(t => t.id !== at.task) }));
    return mapSection(removed, target.id, s => ({ ...s, open: true, tasks: [...s.tasks, task] }));
  },
  /** セクションの並びを逆にする(セクションの要素は、中の作業ごと同じまま動く) */
  reverse: (state: BoardState): BoardState => ({ ...state, sections: [...state.sections].reverse() }),
};

/** 開いているセクションの作業を、画面の順に並べたもの(↑↓ で動くときに使う)。[セクション, 作業] の組 */
export function visible(state: BoardState): [string, string][] {
  return state.sections.flatMap(section => section.open ? section.tasks.map(task => [section.id, task.id] as [string, string]) : []);
}
