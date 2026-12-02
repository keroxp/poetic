import { $, describeRoot, perFrame, persisted, type StorageLike } from "../../lib/poetic.ts";

/** 保存する状態。未設定の項目は既定値(開いている、CSS の既定の幅)になる。 */
interface Layout {
  open?: boolean;
  width?: number;
}

/**
 * サイドバーの開閉と幅。
 * - 状態: クロージャ内の layout だけ。
 * - 出口: apply() だけが DOM(data-* / CSS 変数 / aria-*)と保存先に書く。
 * - 入口: クリック・キー・ドラッグ・外部 API。どれも「layout を書き換えて apply()」。
 * 依存(root, storage)は引数で受け取り、テストで差し替えられるようにする。
 */
export function installSidebar({ root = document.documentElement, storage = localStorage as StorageLike } = {}) {
  const saved = persisted<Layout>(storage, "poetic-01-sidebar", {});
  const layout = saved.read();          // 例: { open: false, width: 300 }
  const min = 160, max = 480;
  const clamp = (width: number) => Math.min(max, Math.max(min, Math.round(width)));
  const isOpen = () => layout.open ?? true;

  const toggleButton = $("[data-toggle-sidebar]");
  const resizer = $("[data-resizer]");
  const sidebar = $(".sidebar");

  function apply(persist = true) {
    // ① 意味だけを属性に書く。表示・非表示や幅の計算は CSS の仕事。
    root.dataset.sidebarOpen = String(isOpen());
    // ② 数値は CSS 変数で渡す。未設定なら CSS の既定値に戻す。
    if (layout.width) root.style.setProperty("--sidebar-width", clamp(layout.width) + "px");
    else root.style.removeProperty("--sidebar-width");
    // ③ アクセシビリティ属性も同じ出口で更新する(更新漏れを防ぐ)。
    toggleButton.setAttribute("aria-pressed", String(isOpen()));
    // ④ 保存は確定したときだけ。
    if (persist) saved.write(layout);
  }

  const toggle = () => { layout.open = !isOpen(); apply(); };

  toggleButton.addEventListener("click", toggle);
  window.addEventListener("keydown", event => {
    // IME 変換中とダイアログ表示中はショートカットを無視する。ダイアログの開閉はブラウザが持つ状態なので、DOM を読む。
    if (event.isComposing || document.querySelector("dialog[open]")) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
      event.preventDefault();
      toggle();
    }
  });

  // ドラッグ: 状態はイベントのたびに更新し、反映は1フレームに1回、保存は離したときに1回。
  const applyDrag = perFrame(() => apply(false));
  resizer.addEventListener("pointerdown", event => {
    event.preventDefault();
    resizer.setPointerCapture(event.pointerId);
    root.dataset.resizing = "";
  });
  resizer.addEventListener("pointermove", event => {
    // ドラッグ中かどうかは、ブラウザが持つポインター捕捉の状態をそのまま読む(複製しない)。
    if (!resizer.hasPointerCapture(event.pointerId)) return;
    layout.width = clamp(event.clientX - sidebar.getBoundingClientRect().left);
    applyDrag();
  });
  const release = () => {
    if (!("resizing" in root.dataset)) return;
    delete root.dataset.resizing;
    applyDrag.cancel();
    apply();
  };
  resizer.addEventListener("pointerup", release);
  resizer.addEventListener("pointercancel", release);
  resizer.addEventListener("dblclick", () => { delete layout.width; apply(); });
  resizer.addEventListener("keydown", event => {
    const step = ({ ArrowLeft: -16, ArrowRight: 16 } as Record<string, number>)[event.key];
    if (!step) return;
    event.preventDefault();
    layout.width = clamp(sidebar.getBoundingClientRect().width + step);
    apply();
  });

  apply(false); // 起動時に一度反映する。読んだだけなので保存はしない。

  // 外部向けの API。ほかのモジュールは layout に直接触れず、これを通して操作する。
  return {
    isOpen,
    setOpen(open: boolean) { layout.open = open; apply(); },
    reset() { for (const key of Object.keys(layout) as (keyof Layout)[]) delete layout[key]; apply(); },
  };
}

const sidebar = installSidebar();
$("[data-reset]").addEventListener("click", () => sidebar.reset());

// 学習用: <html> に書かれた内容を表示する。data-* が JS 向けの通知経路にもなることを示すため、MutationObserver で観測する。
const view = $("[data-dom-view]");
const show = () => { view.textContent = describeRoot(); };
new MutationObserver(show).observe(document.documentElement, { attributes: true });
show();
