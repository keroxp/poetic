import { $, $$, perFrame } from "../../lib/poetic.ts";

interface Pane {
  id: number;
  element: HTMLElement;
  textarea: HTMLTextAreaElement;
}
type Direction = "row" | "column";
interface Leaf { pane: Pane }
interface Split { direction: Direction; ratio: number; children: [Tree, Tree] }
type Tree = Leaf | Split;

interface Counts { created: number; builds: number; tree: Tree }

/**
 * 分割ペイン。
 * - 正: tree(分割の木)と active(操作対象のペイン)。
 * - 葉のペインは一度だけ作り、要素を使い回す(手動の key)。
 * - 分割用の箱と境界線は、木が変わるたびに build() で作り直す。
 */
export function installSplitPanes({ root, onChange = () => {} }: { root: HTMLElement; onChange?: (counts: Counts) => void }) {
  let nextId = 1;
  let created = 0;   // ペイン要素を作った回数
  let builds = 0;    // 箱を作り直した回数

  function createPane(): Pane {
    created++;
    const id = nextId++;
    const element = document.createElement("section");
    element.className = "pane";
    element.dataset.paneId = String(id);
    element.innerHTML = `<div class="pane-header"><span>ペイン ${id}</span></div><textarea aria-label="ペイン ${id}"></textarea>`;
    const textarea = $<HTMLTextAreaElement>("textarea", element);
    textarea.value = `ペイン ${id} の内容。\nここに書いた文字やカーソル位置は、分割しても失われません。\n`;
    const pane = { id, element, textarea };
    // ペインごとのリスナーは作成時に1回だけ付ける。要素を使い回すので付け直しは起きない。
    element.addEventListener("focusin", () => setActive(pane));
    element.addEventListener("pointerdown", () => setActive(pane), true);
    return pane;
  }

  let active = createPane();
  let tree: Tree = { pane: active };

  function setActive(pane: Pane) {
    if (active === pane) return;
    active = pane;
    paint();
  }

  // 作り直しを伴わない見た目の更新(操作対象の印)。
  function paint() {
    for (const pane of panes()) pane.element.dataset.active = String(pane === active);
    onChange({ created, builds, tree });
  }

  function panes(node: Tree = tree): Pane[] {
    return "pane" in node ? [node.pane] : node.children.flatMap(child => panes(child));
  }

  // 木の操作(純粋に近い部分)。葉を探して置き換える。
  function replaceLeaf(node: Tree, target: Pane, make: (leaf: Leaf) => Tree): Tree {
    if ("pane" in node) return node.pane === target ? make(node) : node;
    return { ...node, children: [replaceLeaf(node.children[0], target, make), replaceLeaf(node.children[1], target, make)] };
  }
  function removeLeaf(node: Tree, target: Pane): Tree | null {
    if ("pane" in node) return node.pane === target ? null : node;
    const a = removeLeaf(node.children[0], target);
    const b = removeLeaf(node.children[1], target);
    if (!a) return b;      // 片方が消えたら、残った側が親の位置に繰り上がる
    if (!b) return a;
    return { ...node, children: [a, b] };
  }

  function split(direction: Direction) {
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
    tree = removeLeaf(tree, active)!;                  // 葉が 2 つ以上あるので、木は空にならない
    active = (order[index + 1] ?? order[index - 1])!;  // 同じ理由で、隣のペインは必ずある
    render();
    active.textarea.focus();
  }

  function render() {
    // 要素を DOM から外して付け直すとフォーカスが外れるので、覚えて戻す。
    const current = document.activeElement;
    const focused = current instanceof HTMLTextAreaElement && root.contains(current)
      ? { textarea: current, start: current.selectionStart, end: current.selectionEnd }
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

  function build(node: Tree, flex: string): HTMLElement {
    if ("pane" in node) {
      node.pane.element.style.flex = flex;
      return node.pane.element;               // 既存の要素をそのまま返す(移動するだけ)
    }
    const box = document.createElement("div"); // 箱は毎回新しく作る
    box.className = "split";
    box.dataset.direction = node.direction;
    box.style.flex = flex;
    const flexes = () => [`${node.ratio} 1 0`, `${1 - node.ratio} 1 0`] as const;
    const first = build(node.children[0], flexes()[0]);
    const second = build(node.children[1], flexes()[1]);
    const divider = createDivider(node, box, () => {
      const [a, b] = flexes();
      first.style.flex = a;
      second.style.flex = b;
    });
    box.append(first, divider, second);
    return box;
  }

  // 境界線のドラッグ: 比率を node に書き、反映は1フレームに1回。作り直しはしない。
  function createDivider(node: Split, box: HTMLElement, applyRatio: () => void) {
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

const counts = $<HTMLOutputElement>("[data-counts]");
const treeView = $("[data-tree-view]");
const describe = (node: Tree): string => "pane" in node ? `ペイン${node.pane.id}` : `${node.direction}(${describe(node.children[0])}, ${describe(node.children[1])})`;
const panes = installSplitPanes({
  root: $("[data-root]"),
  onChange({ created, builds, tree }) {
    counts.value = `ペイン要素を作った回数: ${created} ／ 箱を作り直した回数: ${builds}`;
    treeView.textContent = `tree = ${describe(tree)}`;
  },
});
for (const button of $$("[data-split]")) {
  button.addEventListener("click", () => panes.split(button.dataset.split as Direction));
}
$("[data-close]").addEventListener("click", () => panes.close());
