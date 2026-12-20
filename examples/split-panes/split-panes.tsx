import { type StanzaDefinition, html, css, defineState, defineRef, defineDerived, defineEach, defineInitial, defineName } from "poetic";
import * as model from "./panes.model.ts";

/**
 * 分割ペイン。分割の木から、ペインと境界線を「平らな一覧」として作り、位置は要素ごとの CSS 変数から CSS が決める。
 * 分割の箱を作らないので、木を変えてもペインの要素は DOM の中で動かない(入力中の文字・カーソル・スクロールが残る)。
 */
export const SplitPanes = (): StanzaDefinition => {
  const [state, actions] = defineState(model.initial, model.actions);
  const view = defineDerived(state, st => ({ tree: model.describe(st) }));
  // 学習用の表示:ペインの要素を作った回数と、既存の要素を DOM から外して付け直した回数
  const [stats, count] = defineState(
    { created: model.panes(model.initial).length, detached: 0 },
    { add: (st, created: number, detached: number) => ({ created: st.created + created, detached: st.detached + detached }) },
  );
  const area = defineRef("div");
  const paneLayer = defineRef("div");
  const dividerLayer = defineRef("div");
  const field = defineRef("textarea");
  const panes = defineEach(state, model.panes, pane => pane.id);
  const text = defineInitial(panes, pane => pane.text);   // 行を作ったときの入力欄の中身。入力中の文字は欄が持つ
  const dividers = defineEach(state, model.dividers, divider => divider.id);
  // 要素ごとの位置は CSS 変数に束縛する。@property で inherits: false に登録する(登録しないと子孫に受け継がれ、子が多いと遅い)
  const x = defineName("x"), y = defineName("y"), w = defineName("w"), h = defineName("h");
  const place = (item: { bind: { x: any; y: any; w: any; h: any } }) => ({ [`--${x}`]: item.bind.x, [`--${y}`]: item.bind.y, [`--${w}`]: item.bind.w, [`--${h}`]: item.bind.h });

  return {
    view: html(
      <div class="split-panes">
        <div class="toolbar">
          <button type="button" onclick={actions.splitRow}>右に分割</button>
          <button type="button" onclick={actions.splitColumn}>下に分割</button>
          <button type="button" onclick={actions.close}>操作対象を閉じる</button>
          <output>ペイン要素を作った回数: <span>{stats.bind.created}</span> / 既存のペインを外して付け直した回数: <span>{stats.bind.detached}</span></output>
        </div>
        <div class="area" ref={area}>
          <div class="panes" ref={paneLayer}>
            {panes.map(pane => (
              <section
                class="pane"
                style={place(pane)}
                data-active={pane.bind.active}
                onfocusin={actions.setActive.with(pane.bind.id)}
                onpointerdown={actions.setActive.with(pane.bind.id)}
              >
                <div class="pane-header"><span>{pane.bind.label}</span></div>
                <textarea ref={field} aria-label={pane.bind.label}>{text}</textarea>
              </section>
            ))}
          </div>
          <div class="dividers" ref={dividerLayer}>
            {dividers.map(divider => (
              <div
                class="divider"
                role="separator"
                aria-label="ペインの境界"
                tabindex={0}
                aria-orientation={divider.bind.orientation}
                data-direction={divider.bind.direction}
                data-dragging={divider.bind.dragging}
                style={place(divider)}
                ondblclick={actions.resetRatio.with(divider.bind.id)}
              />
            ))}
          </div>
        </div>
        <pre class="dom-view">{view.bind.tree}</pre>
      </div>
    ),
    // 位置は style={{ "--x": … }} で束縛した CSS 変数を var() で読む
    style: css`
      @property --${x} { syntax: "<number>"; inherits: false; initial-value: 0; }
      @property --${y} { syntax: "<number>"; inherits: false; initial-value: 0; }
      @property --${w} { syntax: "<number>"; inherits: false; initial-value: 1; }
      @property --${h} { syntax: "<number>"; inherits: false; initial-value: 1; }
      :scope { display: grid; grid-template-rows: auto 1fr auto; min-height: 0; }
      .toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; padding: 8px 16px; border-bottom: 1px solid var(--border); }
      output { color: var(--muted); font-size: 13px; }
      .area { position: relative; min-height: 0; }
      .panes, .dividers { position: absolute; inset: 0; }
      .dividers { pointer-events: none; }
      .pane, .divider {
        position: absolute;
      }
      .pane {
        left: calc(var(--${x}) * 100% + 3px); top: calc(var(--${y}) * 100% + 3px);
        width: calc(var(--${w}) * 100% - 6px); height: calc(var(--${h}) * 100% - 6px);
        display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: 4px; overflow: hidden;
      }
      .pane-header { display: flex; gap: 6px; align-items: center; padding: 4px 8px; border-bottom: 1px solid var(--border); font-size: 12px; color: var(--muted); }
      .pane[data-active="true"] .pane-header { color: var(--accent); background: var(--accent-soft); }
      textarea { flex: 1; resize: none; border: 0; padding: 8px; font: inherit; color: inherit; background: transparent; }
      textarea:focus { outline: none; }
      .divider { pointer-events: auto; }
      .divider[data-direction="row"] {
        left: calc(var(--${x}) * 100% - 3px); top: calc(var(--${y}) * 100%);
        width: 6px; height: calc(var(--${h}) * 100%); cursor: col-resize;
      }
      .divider[data-direction="column"] {
        left: calc(var(--${x}) * 100%); top: calc(var(--${y}) * 100% - 3px);
        width: calc(var(--${w}) * 100%); height: 6px; cursor: row-resize;
      }
      .divider:hover, .divider[data-dragging="true"] { background: var(--accent); }
    `,
    connect: ({ use, signal, unsafeElement }) => {
      const areaBox = use(area);
      const layer = use(dividerLayer);
      const live = use(actions);
      const current = use(state);
      const lines = use(dividers);
      const paneRows = use(panes);
      let active = current.get().active;
      // 描き直した後で、操作対象になったペインの入力欄にフォーカスを移す
      current.subscribe(st => {
        if (st.active === active) return;
        active = st.active;
        paneRows.ref(String(active), field)?.focus();
      }, { signal });

      // 境界線のドラッグ:ポインタの位置を、分割した領域に対する比率にする
      let drag: { id: string; pointer: number } | null = null;
      layer.addEventListener("pointerdown", event => {
        const id = lines.keyOf(event);
        if (!id) return;
        event.preventDefault();
        lines.element(id)!.setPointerCapture(event.pointerId);
        drag = { id, pointer: event.pointerId };
        live.startDrag(id);
      }, { signal });
      layer.addEventListener("pointermove", event => {
        if (!drag || event.pointerId !== drag.pointer) return;
        const rect = model.splitRect(current.get(), drag.id);
        if (!rect) return;
        const box = areaBox.getBoundingClientRect();   // レイアウトはブラウザが持つ状態なので読んでよい
        const ratio = rect.direction === "row"
          ? (event.clientX - box.left - rect.x * box.width) / (rect.w * box.width)
          : (event.clientY - box.top - rect.y * box.height) / (rect.h * box.height);
        live.setRatio(drag.id, ratio);
      }, { signal });
      const release = () => {
        if (!drag) return;
        drag = null;
        live.endDrag();
      };
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) layer.addEventListener(type, release, { signal });

      // 学習用の表示:DOM の変化を観察して数え、数は状態に入れる(観察は読むだけなので生の要素を使う)
      const counter = use(count);
      const container = unsafeElement(use(paneLayer));
      const seen = new WeakSet<Node>(container.children);
      const observer = new MutationObserver(records => {
        let created = 0;
        let detached = 0;
        for (const record of records) {
          for (const node of record.removedNodes) if (node instanceof Element && node.isConnected) detached++;
          for (const node of record.addedNodes) if (node instanceof Element && node.hasAttribute("data-key") && !seen.has(node)) { seen.add(node); created++; }
        }
        if (created || detached) counter.add(created, detached);
      });
      observer.observe(container, { childList: true });
      signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    },
  };
};
