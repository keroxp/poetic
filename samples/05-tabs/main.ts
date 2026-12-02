import { $, $$, persisted, type StorageLike } from "../../lib/poetic.ts";
import * as model from "./tabs-model.ts";
import type { TabsState } from "./tabs-model.ts";

const documents = new Map<string, { title: string; text: string }>([
  ["spring", { title: "春", text: "春はあけぼの。やうやう白くなりゆく山ぎは、すこしあかりて、紫だちたる雲のほそくたなびきたる。" }],
  ["summer", { title: "夏", text: "夏は夜。月のころはさらなり。やみもなほ、蛍の多く飛びちがひたる。" }],
  ["autumn", { title: "秋", text: "秋は夕暮れ。夕日のさして山の端いと近うなりたるに、烏の寝どころへ行くとて、三つ四つ、二つ三つなど飛びいそぐさへあはれなり。" }],
  ["winter", { title: "冬", text: "冬はつとめて。雪の降りたるは言ふべきにもあらず、霜のいと白きも、またさらでもいと寒きに、火など急ぎおこして、炭もて渡るもいとつきづきし。" }],
]);

/**
 * タブの UI。
 * 状態は1つの値 state だけで、変更は必ず update(model.xxx(state, ...)) を通る。
 * 「状態を変えたら render() を呼ぶ」という約束を、update() の1か所に閉じ込めている。
 */
export function installTabs({ storage = localStorage as StorageLike } = {}) {
  // 保存された値の形は保証されないので unknown として読み、restore で検証する。
  const saved = persisted<unknown>(storage, "poetic-05-tabs", null);
  let state = model.restore(saved.read());
  let dragging: string | undefined;   // ドラッグ中のタブ ID(一時的な状態。保存しない)

  const docList = $("[data-docs]");
  const tabBar = $("[data-tab-bar]");
  const content = $("[data-content]");

  function update(next: TabsState) {
    if (next === state) return;   // 純粋関数が同じ値を返したら、何も変わっていない
    state = next;
    saved.write(state);
    render();
  }

  function render() {
    // 文書一覧: 選択中の文書の印だけを更新する(行は起動時に1回作るだけ)。
    for (const button of $$("[data-doc]", docList)) {
      button.setAttribute("aria-current", String(button.dataset.doc === state.active));
    }
    // タブバー: 丸ごと作り直す。状態はすべて state にあるので、捨てても失われない。
    tabBar.hidden = !state.tabs.length;
    tabBar.replaceChildren(...state.tabs.map(tab));
    // 本文
    const doc = state.active ? documents.get(state.active) : undefined;
    content.dataset.empty = String(!doc);
    content.textContent = doc?.text ?? "左の一覧から文書を開いてください。";
  }

  function tab(id: string) {
    const element = document.createElement("div");
    element.className = "tab";
    element.setAttribute("role", "tab");
    element.setAttribute("aria-selected", String(id === state.active));
    element.dataset.preview = String(id === state.preview);
    element.draggable = true;

    const title = document.createElement("button");
    title.type = "button";
    title.className = "tab-title";
    title.textContent = documents.get(id)?.title ?? id;
    title.addEventListener("click", () => update(model.open(state, id)));
    element.addEventListener("dblclick", () => update(model.pin(state, id)));

    const close = document.createElement("button");
    close.type = "button";
    close.className = "tab-close";
    close.textContent = "×";
    close.setAttribute("aria-label", `${title.textContent}を閉じる`);
    close.addEventListener("click", () => update(model.close(state, id)));
    element.addEventListener("auxclick", event => { if (event.button === 1) update(model.close(state, id)); });

    // ドラッグ中の印は、作り直さずに属性を付け外しする。
    element.addEventListener("dragstart", event => {
      dragging = id;
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", id);
      }
      requestAnimationFrame(() => { element.dataset.dragging = ""; });
    });
    element.addEventListener("dragover", event => {
      if (!dragging) return;
      event.preventDefault();
      clearDropMarks();
      if (dragging !== id) element.dataset.drop = isAfter(element, event) ? "after" : "before";
    });
    element.addEventListener("drop", event => {
      if (!dragging) return;
      event.preventDefault();
      const index = state.tabs.indexOf(id) + (isAfter(element, event) ? 1 : 0);
      const moved = dragging;
      endDrag();
      update(model.move(state, moved, index));
    });
    element.addEventListener("dragend", endDrag);
    element.append(title, close);
    return element;
  }

  const isAfter = (element: HTMLElement, event: MouseEvent) => {
    const rect = element.getBoundingClientRect();
    return event.clientX > rect.left + rect.width / 2;
  };
  function clearDropMarks() {
    for (const element of tabBar.children as HTMLCollectionOf<HTMLElement>) delete element.dataset.drop;
  }
  function endDrag() {
    dragging = undefined;
    clearDropMarks();
    for (const element of tabBar.children as HTMLCollectionOf<HTMLElement>) delete element.dataset.dragging;
  }

  // 文書一覧は静的なので、起動時に1回だけ作る。
  docList.replaceChildren(...[...documents].map(([id, doc]) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "doc";
    button.dataset.doc = id;
    button.textContent = doc.title;
    button.addEventListener("click", () => update(model.open(state, id)));
    button.addEventListener("dblclick", () => update(model.open(state, id, { pin: true })));
    item.append(button);
    return item;
  }));

  window.addEventListener("keydown", event => {
    if (event.isComposing || !event.altKey) return;
    const digit = Number(event.code.replace("Digit", ""));   // Alt で文字が変わる配列でも位置で判定する
    if (!(digit >= 1 && digit <= 9)) return;
    event.preventDefault();
    update(model.selectByDigit(state, digit));
  });

  render();
  return { getState: () => state };
}

installTabs();
