import { $, $$, createStore, describeRoot, perFrame } from "../../lib/poetic.ts";

interface Editor {
  section: HTMLElement;
  name: string;
  textarea: HTMLTextAreaElement;
}

// 共有ストア: 操作対象のエディタ。どのモジュールも互いを import せず、これだけを介してつながる。
// 実アプリでは独立したモジュール(active-editor.ts など)に置く。
const activeEditor = createStore<Editor | undefined>(undefined);

/** エディタ群。フォーカスされたら activeEditor に書く。自分の見た目は data-active で表す。 */
function installEditors() {
  const editors = $$("[data-editor]").map((section): Editor => ({
    section,
    name: $("h2", section).textContent ?? "",
    textarea: $<HTMLTextAreaElement>("textarea", section),
  }));
  for (const editor of editors) {
    editor.textarea.addEventListener("focus", () => activeEditor.set(editor));
  }
  // 自分自身もストアの購読者になる。どこから activeEditor が変わっても、見た目が追従する。
  activeEditor.subscribe(current => {
    for (const editor of editors) editor.section.dataset.active = String(editor === current);
  });
  activeEditor.set(editors[0]);
}

/** ステータスバー。エディタのモジュールを知らず、ストアだけを見る。 */
function installStatus() {
  const name = $<HTMLOutputElement>("[data-status-name]");
  const length = $<HTMLOutputElement>("[data-status-length]");
  let unlisten = () => {};
  const render = () => {
    const current = activeEditor.get();
    name.value = current?.name ?? "—";
    length.value = String(current?.textarea.value.length ?? 0);
  };
  activeEditor.subscribe(current => {
    // 購読先が変わったら、前のエディタへのリスナーを外す。外し忘れはリークになる。
    unlisten();
    const controller = new AbortController();
    current?.textarea.addEventListener("input", render, { signal: controller.signal });
    unlisten = () => controller.abort();
    render();
  });
  render();
}

/** パネルの開閉。<html data-stats-open> を書くだけで、誰が見ているかは知らない。 */
function installStatsToggle({ root = document.documentElement } = {}) {
  const button = $("[data-toggle-stats]");
  let open = false;
  const apply = () => {
    root.dataset.statsOpen = String(open);
    button.setAttribute("aria-pressed", String(open));
  };
  button.addEventListener("click", () => { open = !open; apply(); });
  apply();
}

/**
 * 頻出語パネル。重い計算なので、開いているときだけ行う。
 * 開閉は installStatsToggle の API を受け取らず、<html> の属性を MutationObserver で観測して知る。
 * data-* 属性が、CSS 向けの出力であると同時に JS 向けの通知経路にもなっている。
 */
function installStats({ root = document.documentElement } = {}) {
  const list = $("[data-stats-list]");
  const count = $<HTMLOutputElement>("[data-stats-count]");
  let computed = 0;
  let shownKey = "";
  const isOpen = () => root.dataset.statsOpen === "true";

  const render = perFrame(() => {
    if (!isOpen()) return;
    const text = activeEditor.get()?.textarea.value ?? "";
    const counts = new Map<string, number>();
    for (const char of text.replace(/[\s、。]/g, "")) counts.set(char, (counts.get(char) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
    count.value = String(++computed);
    // 結果が前回と同じなら DOM を作り直さない(重くなる箇所だけの個別最適化)。
    const key = top.map(([char, n]) => char + n).join();
    if (key === shownKey) return;
    shownKey = key;
    list.replaceChildren(...top.map(([char, n]) => {
      const item = document.createElement("li");
      item.textContent = `${char} × ${n}`;
      return item;
    }));
  });

  new MutationObserver(render).observe(root, { attributes: true, attributeFilter: ["data-stats-open"] });
  let unlisten = () => {};
  activeEditor.subscribe(current => {
    unlisten();
    const controller = new AbortController();
    current?.textarea.addEventListener("input", render, { signal: controller.signal });
    unlisten = () => controller.abort();
    shownKey = "";
    render();
  });
}

// main は配線するだけ。各 install は互いを知らない。
installStatsToggle();
installStats();
installStatus();
installEditors();

const view = $("[data-dom-view]");
const show = () => { view.textContent = describeRoot(); };
new MutationObserver(show).observe(document.documentElement, { attributes: true });
show();
