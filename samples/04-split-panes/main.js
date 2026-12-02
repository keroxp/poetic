import { $, perFrame } from "../../lib/poetic.js";

/**
 * 分割ペイン。
 * - 正: tree(分割の木)と active(操作対象のペイン)。
 * - 葉のペインは一度だけ作り、要素を使い回す(手動の key)。
 * - 分割用の箱と境界線は、木が変わるたびに build() で作り直す。
 *
 * 木の型:
 *   Leaf  = { pane }
 *   Split = { direction: "row" | "column", ratio: number, children: [Tree, Tree] }
 */
export function installSplitPanes({ root, onChange = () => {} }) {
  let nextId = 1;
  let created = 0;   // ペイン要素を作った回数
  let builds = 0;    // 箱を作り直した回数

  function createPane() {
    created++;
    const id = nextId++;
    const element = document.createElement("section");
    element.className = "pane";
    element.dataset.paneId = String(id);
    element.innerHTML = `<div class="pane-header"><span>ペイン ${id}</span></div><textarea aria-label="ペイン ${id}"></textarea>`;
    const textarea = element.querySelector("textarea");
    textarea.value = `ペイン ${id} の内容。\nここに書いた文字やカーソル位置は、分割しても失われません。\n`;
    const pane = { id, element, textarea };
    // ペインごとのリスナーは作成時に1回だけ付ける。要素を使い回すので付け直しは起きない。
    element.addEventListener("focusin", () => setActive(pane));
    element.addEventListener("pointerdown", () => setActive(pane), true);
    return pane;
  }

  let active = createPane();
  let tree = { pane: active };

  function setActive(pane) {
    if (active === pane) return;
    active = pane;
    paint();
  }

  // 作り直しを伴わない見た目の更新(操作対象の印)。
  function paint() {
    for (const pane of panes()) pane.element.dataset.active = String(pane === active);
    onChange({ created, builds, tree });
  }

  function panes(node = tree) {
    return "pane" in node ? [node.pane] : node.children.flatMap(child => panes(child));
  }

  // 木の操作(純粋に近い部分)。葉を探して置き換える。
  function replaceLeaf(node, target, make) {
    if ("pane" in node) return node.pane === target ? make(node) : node;
    return { ...node, children: node.children.map(child => replaceLeaf(child, target, make)) };
  }
  function removeLeaf(node, target) {
    if ("pane" in node) return node.pane === target ? null : node;
    const [a, b] = node.children.map(child => removeLeaf(child, target));
    if (!a) return b;      // 片方が消えたら、残った側が親の位置に繰り上がる
    if (!b) return a;
    return { ...node, children: [a, b] };
  }

  function split(direction) {
    const pane = createPane();
    tree = replaceLeaf(tree, active, leaf => ({ direction, ratio: 0.5, children: [leaf, { pane }] }));
    active = pane;
    render();
    pane.textarea.focus();
  }

  function close() {
    if ("pane" in tree) return;   // 最後の1つは閉じない
    const order = panes();
    const index = order.indexOf(active);
    tree = removeLeaf(tree, active);
    active = order[index + 1] ?? order[index - 1];
    render();
    active.textarea.focus();
  }

  function render() {
    // 要素を DOM から外して付け直すとフォーカスが外れるので、ID で覚えて戻す。
    const focused = document.activeElement instanceof HTMLTextAreaElement && root.contains(document.activeElement)
      ? { textarea: document.activeElement, start: document.activeElement.selectionStart, end: document.activeElement.selectionEnd }
      : undefined;
    // スクロール位置も、付け替えでリセットされることがあるので控えておく。
    const scrolls = new Map(panes().map(pane => [pane, pane.textarea.scrollTop]));
    builds++;
    root.replaceChildren(build(tree, "1 1 0"));
    for (const [pane, top] of scrolls) pane.textarea.scrollTop = top;
    if (focused?.textarea.isConnected) {
      focused.textarea.focus();
      focused.textarea.setSelectionRange(focused.start, focused.end);
    }
    paint();
  }

  function build(node, flex) {
    if ("pane" in node) {
      node.pane.element.style.flex = flex;
      return node.pane.element;               // 既存の要素をそのまま返す(移動するだけ)
    }
    const box = document.createElement("div"); // 箱は毎回新しく作る
    box.className = "split";
    box.dataset.direction = node.direction;
    box.style.flex = flex;
    const flexes = () => [`${node.ratio} 1 0`, `${1 - node.ratio} 1 0`];
    const [first, second] = node.children.map((child, index) => build(child, flexes()[index]));
    const divider = createDivider(node, box, () => {
      const [a, b] = flexes();
      first.style.flex = a;
      second.style.flex = b;
    });
    box.append(first, divider, second);
    return box;
  }

  // 境界線のドラッグ: 比率を node に書き、反映は1フレームに1回。作り直しはしない。
  function createDivider(node, box, applyRatio) {
    const divider = document.createElement("div");
    divider.className = "divider";
    divider.setAttribute("role", "separator");
    divider.setAttribute("aria-orientation", node.direction === "row" ? "vertical" : "horizontal");
    divider.setAttribute("aria-label", "ペインの境界");
    divider.tabIndex = 0;
    const schedule = perFrame(applyRatio);
    divider.addEventListener("pointerdown", event => {
      event.preventDefault();
      divider.setPointerCapture(event.pointerId);
      divider.dataset.dragging = "";
    });
    divider.addEventListener("pointermove", event => {
      if (!divider.hasPointerCapture(event.pointerId)) return;
      const rect = box.getBoundingClientRect();
      const ratio = node.direction === "row" ? (event.clientX - rect.left) / rect.width : (event.clientY - rect.top) / rect.height;
      node.ratio = Math.min(0.9, Math.max(0.1, ratio));
      schedule();
    });
    const release = () => { delete divider.dataset.dragging; };
    divider.addEventListener("pointerup", release);
    divider.addEventListener("pointercancel", release);
    divider.addEventListener("dblclick", () => { node.ratio = 0.5; applyRatio(); });
    return divider;
  }

  render();
  return { split, close };
}

const counts = $("[data-counts]");
const treeView = $("[data-tree-view]");
const describe = node => "pane" in node ? `ペイン${node.pane.id}` : `${node.direction}(${describe(node.children[0])}, ${describe(node.children[1])})`;
const panes = installSplitPanes({
  root: $("[data-root]"),
  onChange({ created, builds, tree }) {
    counts.value = `ペイン要素を作った回数: ${created} ／ 箱を作り直した回数: ${builds}`;
    treeView.textContent = `tree = ${describe(tree)}`;
  },
});
for (const button of document.querySelectorAll("[data-split]")) {
  button.addEventListener("click", () => panes.split(button.dataset.split));
}
$("[data-close]").addEventListener("click", () => panes.close());
