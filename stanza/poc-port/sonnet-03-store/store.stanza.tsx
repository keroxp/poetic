import { Stanza } from "poetic/stanza";
import type { Api, StanzaTools } from "poetic/stanza";
import { statsChannel } from "./stats.channel.ts";
import * as model from "./store-model.ts";

/** 頻出語パネルの開閉。<html> の data-stats-open に書くだけで、誰が見ているかは知らない。 */
export const StatsToggle = Stanza(({ useState, write, html, css, expose }) => {
  const [state, actions] = useState(model.toggleInitial, model.toggleActions);

  write(statsChannel, state, st => ({ open: st.open }));

  html(
    <div class="toolbar">
      <button type="button" aria-pressed={state.bind.open} onClick={actions.toggle}>頻出語パネル</button>
    </div>
  );

  css`:scope { display: flex; gap: 8px; padding: 8px 16px; border-bottom: 1px solid var(--border); }`;

  return expose(({ use }) => ({ state: use(state) }));
});

/**
 * エディタ群。フォーカスされたら操作対象(共有ストア)を書き換える。
 * 他のスタンザには、操作対象の状態と、そのエディタの文章を返す関数だけを公開する。
 */
export const Editors = Stanza(({ useState, useDerive, useRef, html, css, connect, expose }) => {
  const [state, actions] = useState(model.editorsInitial, model.editorsActions);
  const view = useDerive(state, model.editorsView);
  const textA = useRef("textarea");
  const textB = useRef("textarea");

  html(
    <div class="editors">
      <section class="editor" data-editor="a" data-active={view.bind.aActive}>
        <h2>{model.names.a}</h2>
        <textarea aria-label={model.names.a} ref={textA}>{model.texts.a}</textarea>
      </section>
      <section class="editor" data-editor="b" data-active={view.bind.bActive}>
        <h2>{model.names.b}</h2>
        <textarea aria-label={model.names.b} ref={textB}>{model.texts.b}</textarea>
      </section>
    </div>
  );

  // 操作対象のエディタは data-active で表し、CSS が見た目を決める
  css`
    :scope { display: grid; grid-template-columns: 1fr 1fr; min-height: 0; }
    .editor { display: flex; flex-direction: column; border-right: 1px solid var(--border); min-height: 0; }
    .editor h2 { font-size: 13px; margin: 0; padding: 6px 12px; color: var(--muted); border-bottom: 1px solid var(--border); }
    .editor[data-active="true"] h2 { color: var(--accent); background: var(--accent-soft); }
    textarea { flex: 1; resize: none; border: 0; padding: 12px; font: inherit; color: inherit; background: transparent; }
    textarea:focus { outline: none; }
  `;

  connect(({ use, signal }) => {
    const live = use(actions);
    const fields = { a: use(textA), b: use(textB) };
    for (const id of ["a", "b"] as const) {
      fields[id].addEventListener("focus", () => live.activate(id), { signal });
      fields[id].addEventListener("input", () => live.edited(), { signal });
    }
  });

  return expose(({ use }) => {
    const current = use(state);
    const fields = { a: use(textA), b: use(textB) };
    return {
      state: current,
      /** 操作対象のエディタの文章。フォームの値はブラウザが持つので、読むときに引く */
      text: () => fields[current.get().active].value,
    };
  });
});

/** ステータスバー。エディタの中身を知らず、公開された状態と文章だけを見る。 */
export const Status = Stanza(({ useState, useNeeds, html, css, connect }: StanzaTools<{ editors: Api<typeof Editors> }>) => {
  const [state, actions] = useState(model.statusInitial, model.statusActions);
  const deps = useNeeds();

  html(
    <footer class="status" aria-live="polite">
      <span>操作対象: <output>{state.bind.name}</output></span>
      <span>文字数: <output>{state.bind.length}</output></span>
    </footer>
  );

  css`:scope { display: flex; gap: 16px; padding: 4px 16px; border-top: 1px solid var(--border); color: var(--muted); font-size: 13px; }`;

  connect(({ use, signal }) => {
    const live = use(actions);
    const { editors } = use(deps);
    if (!editors) return;
    const render = () => live.show(model.names[editors.state.get().active], editors.text().length);
    editors.state.subscribe(render, { signal });
    render();
  });
});

/**
 * 頻出語パネル。重い計算なので、開いているときだけ行う。
 * 開閉は StatsToggle の状態を購読して知る。見た目の出し分けは <html> の属性(チャネル)を CSS が読む。
 */
export const Stats = Stanza(({ useState, useEach, useNeeds, html, css, connect }: StanzaTools<{ editors: Api<typeof Editors>; toggle: Api<typeof StatsToggle> }>) => {
  const [state, actions] = useState(model.statsInitial, model.statsActions);
  const rows = useEach(state, st => st.top, row => row.char);
  const deps = useNeeds();

  html(
    <aside class="stats" aria-label="頻出語">
      <h2>頻出する文字(操作対象のエディタ)</h2>
      <ol>
        {rows.map(row => <li>{row.bind.label}</li>)}
      </ol>
      <p class="stats-note">計算した回数: <output>{state.bind.computed}</output>(閉じている間は計算しない)</p>
    </aside>
  );

  css`
    :scope { padding: 8px 12px; overflow: auto; font-size: 13px; }
    ${statsChannel.is("open", false)} { display: none; }
    h2 { font-size: 13px; margin: 0 0 6px; color: var(--muted); }
    ol { margin: 0; padding-left: 20px; }
    .stats-note { color: var(--muted); }
  `;

  connect(({ use, signal }) => {
    const live = use(actions);
    const { editors, toggle } = use(deps);
    if (!editors || !toggle) return;
    const render = () => {
      if (!toggle.state.get().open) return;
      live.show(model.top(editors.text()));
    };
    toggle.state.subscribe(render, { signal });
    editors.state.subscribe(render, { signal });
    render();
  });
});
