import { $ } from "../../lib/poetic.ts";

interface Note {
  id: string;
  title: string;
  updated: number;
}

type Sort = "updated" | "title" | "starred";

/**
 * メモの一覧。
 * - 正: notes(ID → データ)、starred / selectedId(ID で持つ UI 状態)。
 * - 写し: DOM。render() のたびに丸ごと作り直す。rows は ID から新しい行を引く索引で、作り直すたびに張り直す。
 * - React の key が担っていた「同一性」を、DOM ではなくデータの ID で管理する。
 */
export function installNoteList({ list, onRender = () => {} }: { list: HTMLElement; onRender?: () => void }) {
  const notes = new Map<string, Note>();         // id → メモ
  const starred = new Set<string>();             // 星付きの ID
  let selectedId: string | undefined;            // 選択中の ID
  let sort: Sort = "updated";
  let editing: { id: string; finish(accept: boolean): void } | undefined;   // 名前の変更中のとき
  const rows = new Map<string, HTMLElement>();   // id → 行の主ボタン(索引。正ではない)
  let nextId = 1;

  const compare: Record<Sort, (a: Note, b: Note) => number> = {
    updated: (a, b) => b.updated - a.updated,
    title: (a, b) => a.title.localeCompare(b.title, "ja"),
    starred: (a, b) => Number(starred.has(b.id)) - Number(starred.has(a.id)) || b.updated - a.updated,
  };
  const ordered = () => [...notes.values()].sort(compare[sort]);
  // 要素が属する行の ID。行の外なら undefined。
  const idOf = (element: Element | null) => element?.closest<HTMLElement>("[data-id]")?.dataset.id;

  function render() {
    // 作り直すと入力中の欄も消えるので、名前の変更中なら先に確定する。
    editing?.finish(true);
    // フォーカスは DOM 要素ではなく ID で覚えておき、作り直した後に同じ ID の新しい行へ戻す。
    const focusedId = list.contains(document.activeElement) ? idOf(document.activeElement) : undefined;
    rows.clear();
    const items = ordered().map(row);
    list.replaceChildren(...(items.length ? items : [emptyRow()]));
    if (focusedId) rows.get(focusedId)?.focus();
    onRender();
  }

  function row(note: Note) {
    const item = document.createElement("li");
    item.className = "row";
    item.dataset.id = note.id;
    item.dataset.selected = String(note.id === selectedId);

    const main = document.createElement("button");
    main.type = "button";
    main.className = "row-main";
    const title = document.createElement("span");
    title.className = "row-title";
    title.textContent = note.title;
    const meta = document.createElement("span");
    meta.className = "row-meta";
    meta.textContent = new Date(note.updated).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    main.append(title, meta);
    main.addEventListener("click", () => select(note.id));
    main.addEventListener("dblclick", () => rename(note.id));

    const star = document.createElement("button");
    star.type = "button";
    star.className = "star";
    star.textContent = "★";
    star.setAttribute("aria-label", "星を付ける");
    star.setAttribute("aria-pressed", String(starred.has(note.id)));
    star.addEventListener("click", () => toggleStar(note.id));

    item.append(main, star);
    rows.set(note.id, main);
    return item;
  }

  function emptyRow() {
    const item = document.createElement("li");
    item.className = "empty";
    item.textContent = "メモがありません";
    return item;
  }

  // ---- 状態を変える操作。どれも「正を書き換えて render()」。 ----

  function add(title = `新しいメモ ${nextId}`) {
    const id = String(nextId++);
    notes.set(id, { id, title, updated: Date.now() });
    selectedId = id;
    render();
    rows.get(id)?.focus();
    return id;
  }

  function remove(id: string) {
    if (!notes.has(id)) return;
    // 削除後のフォーカス先を、削除前の並びから決める。
    const order = ordered().map(note => note.id);
    const index = order.indexOf(id);
    const next = order[index + 1] ?? order[index - 1];
    notes.delete(id);
    starred.delete(id);
    if (selectedId === id) selectedId = next;
    render();
    if (next) rows.get(next)?.focus();
  }

  // 選択だけは作り直さず、属性を書き換える部分更新にする。
  // 作り直すとクリックした要素が消え、続く dblclick が届かなくなるため(作り直し方式の典型的な落とし穴)。
  function select(id: string) {
    if (selectedId === id) return;
    selectedId = id;
    for (const item of list.children as HTMLCollectionOf<HTMLElement>) {
      if (item.dataset.id) item.dataset.selected = String(item.dataset.id === id);
    }
  }
  function toggleStar(id: string) { starred.has(id) ? starred.delete(id) : starred.add(id); render(); }
  function setSort(value: Sort) { sort = value; render(); }
  function touchRandomly() {
    for (const note of notes.values()) note.updated = Date.now() - Math.floor(Math.random() * 7 * 24 * 3600 * 1000);
    render();
  }

  // 名前の変更: 一時的な状態(editing)を持ち、確定時に正へ書き戻して render()。
  function rename(id: string) {
    editing?.finish(true);
    const button = rows.get(id);
    if (!button) return;
    const input = document.createElement("input");
    input.className = "rename";
    input.value = notes.get(id)!.title;
    input.setAttribute("aria-label", "新しい名前");
    let done = false;
    editing = {
      id,
      finish(accept) {
        if (done) return;
        done = true;
        editing = undefined;              // render() から再び呼ばれないよう、先に外す
        const value = input.value.trim();
        if (accept && value) Object.assign(notes.get(id)!, { title: value, updated: Date.now() });
        render();
        rows.get(id)?.focus();
      },
    };
    input.addEventListener("keydown", event => {
      if (event.isComposing) return;       // IME 変換の確定 Enter では確定しない
      if (event.key === "Enter") editing?.finish(true);
      if (event.key === "Escape") editing?.finish(false);
    });
    input.addEventListener("blur", () => editing?.finish(true));
    button.replaceWith(input);             // 一時的な UI は作り直さずに差し替える
    input.select();
  }

  // キー操作は一覧全体で1つだけ登録する(行ごとに付け直さない)。
  list.addEventListener("keydown", event => {
    if (editing || event.isComposing) return;
    const id = idOf(document.activeElement);
    if (!id) return;
    const order = ordered().map(note => note.id);
    const index = order.indexOf(id);
    const focusAt = (at: number) => { const next = order[at]; if (next) rows.get(next)?.focus(); };
    const actions: Record<string, () => void> = {
      ArrowDown: () => focusAt(index + 1),
      ArrowUp: () => focusAt(index - 1),
      Delete: () => remove(id),
      Backspace: () => remove(id),
      F2: () => rename(id),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  });

  render();
  return { add, remove, select, toggleStar, setSort, touchRandomly, rename };
}

let renders = 0;
const counter = $<HTMLOutputElement>("[data-render-count]");
const notes = installNoteList({ list: $("[data-list]"), onRender: () => { counter.value = String(++renders); } });
for (const title of ["買い物リスト", "旅行の計画", "読書メモ", "会議の議事録"]) notes.add(title);
notes.touchRandomly();
$("[data-add]").addEventListener("click", () => notes.add());
$("[data-shuffle]").addEventListener("click", () => notes.touchRandomly());
const sortSelect = $<HTMLSelectElement>("[data-sort]");
sortSelect.addEventListener("change", () => notes.setSort(sortSelect.value as Sort));
