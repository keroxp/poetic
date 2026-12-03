import { Stanza, type Api, type Lease, type StanzaTools } from "poetic/stanza";
import { persisted } from "../../../lib/poetic.ts";
import { sidebarChannel } from "./sidebar.channel.ts";
import * as model from "./sidebar-model.ts";

/** サイドバー本体と、幅を変えるつまみ。開閉と幅をチャネルに書く。 */
export const Sidebar = Stanza(({ State, Actions, Refs, write, html, css, connect, expose }) => {
  const state = State(model.initial);
  const actions = Actions(state, {
    toggle: model.toggle,
    resize: model.resize,
    nudge: model.nudge,
    resetWidth: model.resetWidth,
    reset: model.reset,
  });
  const refs = Refs({ sidebar: "aside", resizer: "div" });

  // ドラッグ中かどうかは確定した状態ではないので、写しはいつも false。ドラッグ中は borrow で上書きする
  write(sidebarChannel, state, st => ({ open: st.open, width: st.width, resizing: false }));

  html(
    <aside class="sidebar" aria-label="サイドバー" ref={refs.sidebar}>
      <div class="sidebar-body">
        <ul>
          <li>メモ 1</li>
          <li>メモ 2</li>
          <li>メモ 3</li>
        </ul>
      </div>
      <div
        class="resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="サイドバーの幅"
        tabindex={0}
        title="ドラッグで幅を変更(ダブルクリックで元に戻す、←→キーでも変更)"
        ref={refs.resizer}
        onDblClick={actions.resetWidth}
      />
    </aside>
  );

  css`
    :scope { position: relative; border-right: 1px solid var(--border); min-height: 0; }
    ${sidebarChannel.is("open", false)} { display: none; }
    .sidebar-body { height: 100%; overflow: auto; padding: 12px; }
    ul { margin: 0; padding-left: 18px; }
    .resizer { position: absolute; z-index: 1; top: 0; right: -4px; width: 7px; height: 100%; cursor: col-resize; }
    .resizer:hover, ${sidebarChannel.is("resizing", true)} .resizer { background: var(--accent-soft); }
  `;

  connect(({ use, signal, borrow }) => {
    const { sidebar, resizer } = use(refs);
    const live = use(actions);
    const current = use(state);

    // 保存:復元してから、確定した変更のたびに書く(ドラッグ中は状態が変わらないので書かない)
    const saved = persisted<unknown>(localStorage, "poetic-stanza-01-sidebar", null);
    current.set(model.restore(saved.read()));
    current.subscribe(layout => saved.write(layout), { signal });

    // ドラッグ:幅と「ドラッグ中」を借りて直接書き、離したら確定して返す
    let drag: { width: Lease<number>; resizing: Lease<boolean>; value: number | null } | null = null;
    resizer.addEventListener("pointerdown", event => {
      event.preventDefault();
      release();   // 前のドラッグの pointerup が届いていなければ、ここで確定して返す(二重に借りない)
      resizer.setPointerCapture(event.pointerId);
      drag = { width: borrow(sidebarChannel, "width"), resizing: borrow(sidebarChannel, "resizing"), value: null };
      drag.resizing.set(true);
    }, { signal });
    resizer.addEventListener("pointermove", event => {
      if (!drag || !resizer.hasPointerCapture(event.pointerId)) return;
      drag.value = event.clientX - sidebar.getBoundingClientRect().left;
      drag.width.set(drag.value);
    }, { signal });
    const release = () => {
      if (!drag) return;
      if (drag.value !== null) live.resize(drag.value);
      drag.width.release();
      drag.resizing.release();
      drag = null;
    };
    resizer.addEventListener("pointerup", release, { signal });
    resizer.addEventListener("pointercancel", release, { signal });
    resizer.addEventListener("lostpointercapture", release, { signal });

    resizer.addEventListener("keydown", event => {
      const step = ({ ArrowLeft: -16, ArrowRight: 16 } as Record<string, number>)[event.key];
      if (!step) return;
      event.preventDefault();
      live.nudge(step);
    }, { signal });

    window.addEventListener("keydown", event => {
      if (event.isComposing || document.querySelector("dialog[open]")) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
        event.preventDefault();
        live.toggle();
      }
    }, { signal });
  });

  return expose(({ use }) => {
    const current = use(state);
    const live = use(actions);
    return {
      isOpen: () => current.get().open,
      toggle: live.toggle,
      reset: live.reset,
      onChange: (listener: (open: boolean) => void, signal: AbortSignal) => current.subscribe(st => listener(st.open), { signal }),
    };
  });
});

/** 本文の上の操作ボタン。サイドバーの API に依存する。 */
export const Toolbar = Stanza(({ State, Actions, Needs, Refs, html, css, connect }: StanzaTools<{ sidebar: Api<typeof Sidebar> }>) => {
  const deps = Needs();
  // サイドバーの開閉を、自分の状態に写す(aria-pressed は状態から描く)
  const state = State({ open: true });
  const actions = Actions(state, { reflect: (_, open: boolean) => ({ open }) });
  const refs = Refs({ toggle: "button", reset: "button" });

  html(
    <div class="actions">
      <button type="button" aria-pressed={state.bind.open} title="サイドバーを開閉(⌘B / Ctrl+B)" ref={refs.toggle}>サイドバー</button>
      <button type="button" ref={refs.reset}>保存した状態を消す</button>
    </div>
  );

  css`:scope { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }`;

  connect(({ use, signal }) => {
    const { sidebar } = use(deps);
    const { toggle, reset } = use(refs);
    // 他のスタンザの状態は、購読して自分の状態に写す。属性はランタイムが描く
    const live = use(actions);
    live.reflect(sidebar.isOpen());
    sidebar.onChange(live.reflect, signal);
    // 依存の API を呼ぶ操作は Actions で書けないので、リスナーで書く(未決 A3)
    toggle.addEventListener("click", () => sidebar.toggle(), { signal });
    reset.addEventListener("click", () => sidebar.reset(), { signal });
  });
});
