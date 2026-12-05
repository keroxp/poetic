import { Stanza, type Api, type StanzaTools } from "poetic/stanza";
import * as model from "./editor-model.ts";

// ---- ペイン(一覧の行に置くスタンザ。行ごとにインスタンスができる) ----

interface PaneProps extends model.PaneView {
  focus: (id: string) => void;
}

/** エディタのペイン 1 つ。本文は入力欄が持ち、折り返しはインスタンスごとの状態。外には API で操作させる */
export const Editor = Stanza(({ props, useState, useRef, html, css, expose }: StanzaTools<PaneProps>) => {
  const [state, actions] = useState({ wrap: true }, { toggleWrap: s => ({ wrap: !s.wrap }) });
  const area = useRef("textarea");

  html(
    <section class="pane" data-focused={props.bind.focused} data-wrap={state.bind.wrap}>
      <header>
        <span class="title">{props.bind.title}</span>
        <span class="position">#<span>{props.bind.position}</span></span>
        <button type="button" onClick={actions.toggleWrap}>折り返し</button>
      </header>
      <textarea ref={area} aria-label="本文" onFocus={props.focus.with(props.bind.id)}></textarea>
    </section>
  );

  css`
    :scope { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--border); border-radius: 6px; }
    :scope[data-focused="true"] { border-color: var(--accent); }
    header { display: flex; gap: 8px; align-items: center; padding: 4px 8px; background: var(--surface); font-size: 13px; }
    .position { color: var(--muted); margin-right: auto; }
    textarea { flex: 1; min-height: 160px; border: 0; padding: 8px; font: inherit; background: var(--paper); color: inherit; resize: none; white-space: pre; }
    :scope[data-wrap="true"] textarea { white-space: pre-wrap; }
  `;

  return expose(({ use }) => {
    const field = use(area);
    return {
      /** 選んでいる範囲を大文字にする。選んでいなければ全体 */
      uppercase(): void {
        const { value } = field;
        const start = field.selectionStart ?? 0, end = field.selectionEnd ?? 0;
        const [from, to] = start === end ? [0, value.length] : [start, end];
        field.value = value.slice(0, from) + value.slice(from, to).toUpperCase() + value.slice(to);
        field.setSelectionRange(from, to);
      },
      stats: () => ({ chars: [...field.value].length, lines: field.value === "" ? 0 : field.value.split("\n").length }),
      focus: () => field.focus(),
    };
  });
});

// ---- 下書き(固定で 2 か所に置くスタンザ) ----

export const Note = Stanza(({ props, useRef, html, css, expose }: StanzaTools<{ label: string }>) => {
  const area = useRef("textarea");

  html(
    <label class="note">
      <span>{props.bind.label}</span>
      <textarea ref={area}></textarea>
    </label>
  );

  css`
    :scope { display: flex; flex-direction: column; gap: 4px; flex: 1; font-size: 13px; color: var(--muted); }
    textarea { min-height: 60px; font: inherit; color: var(--text); background: var(--paper); border: 1px solid var(--border); border-radius: 6px; padding: 6px; }
  `;

  return expose(({ use }) => {
    const field = use(area);
    return {
      text: () => field.value,
      setText: (text: string) => { field.value = text; },
    };
  });
});

/** 2 つの下書きを入れ替える。兄弟のインスタンスを ref で受け取る */
export const DraftTools = Stanza(({ props, useRef, html, connect }: StanzaTools<{ a: Api<typeof Note>; b: Api<typeof Note> }>) => {
  const swap = useRef("button");

  html(
    <div class="draft-tools">
      <button type="button" ref={swap}>A と B を入れ替え</button>
    </div>
  );

  connect(({ use, signal }) => {
    use(swap).addEventListener("click", () => {
      const { a, b } = use(props);
      const text = a.text();
      a.setText(b.text());
      b.setText(text);
    }, { signal });
  });
});

// ---- 全体 ----

export const Workspace = Stanza(({ useState, useDerive, useEach, useRef, html, css, connect }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const panes = useEach(state, model.panes, pane => pane.id);
  const editor = useRef(Editor);
  const draftA = useRef(Note);
  const draftB = useRef(Note);
  const upper = useRef("button");
  const count = useRef("button");

  html(
    <div class="workspace">
      <div class="toolbar">
        <button type="button" onClick={actions.split}>分割</button>
        <button type="button" onClick={actions.closeFocused} disabled={view.bind.cannotClose}>閉じる</button>
        <button type="button" onClick={actions.moveLeft} disabled={view.bind.cannotMoveLeft}>← 移動</button>
        <button type="button" ref={upper}>大文字に</button>
        <button type="button" ref={count}>文字数</button>
        <span class="status">{state.bind.status}</span>
      </div>
      <div class="panes">
        {panes.map(row => (
          <Editor ref={editor} id={row.bind.id} title={row.bind.title} focused={row.bind.focused} position={row.bind.position} focus={actions.focus} />
        ))}
      </div>
      <div class="drafts">
        <Note ref={draftA} label="下書き A" />
        <Note ref={draftB} label="下書き B" />
        <DraftTools a={draftA} b={draftB} />
      </div>
    </div>
  );

  css`
    .toolbar { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
    .status { color: var(--muted); font-size: 13px; margin-left: auto; }
    .panes { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
    .drafts { display: flex; gap: 8px; align-items: end; margin-top: 12px; }
  `;

  connect(({ use, signal }) => {
    const live = use(actions);
    // 操作しているペインの API を、行のキーで引く
    const focusedEditor = () => use(panes).ref(use(state).get().focused, editor);
    use(upper).addEventListener("click", () => {
      focusedEditor()?.uppercase();
      focusedEditor()?.focus();
    }, { signal });
    use(count).addEventListener("click", () => {
      const stats = focusedEditor()?.stats();
      live.report(stats ? `${stats.chars} 文字 / ${stats.lines} 行` : "ペインがありません");
    }, { signal });
  });
});
