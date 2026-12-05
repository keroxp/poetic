import { Island, Stanza, type StanzaTools } from "poetic/stanza";
import { persisted } from "../support.ts";
import * as model from "./note-model.ts";

/** 保存した HTML を島に入れる前に、スクリプトになりうるものを外す */
function sanitize(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  for (const el of doc.body.querySelectorAll("script, style, iframe, object, embed, link, meta")) el.remove();
  for (const el of doc.body.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      if (attr.name.startsWith("on") || /^\s*javascript:/i.test(attr.value)) el.removeAttribute(attr.name);
    }
  }
  return doc.body.innerHTML;
}

const countChars = (el: HTMLElement) => [...(el.textContent ?? "").replace(/\s/g, "")].length;

/**
 * リッチテキストの編集欄。本文は島(contenteditable)の中にあり、ブラウザが構造を作る。
 * ランタイムが描くのは、ツールバーの押下状態と文字数だけ。
 */
export const Editor = Stanza(({ useNeeds, useState, useDerive, useRef, html, css, connect }: StanzaTools<{ body: string; commit: (body: string) => void }>) => {
  const deps = useNeeds();
  const [state, actions] = useState(model.editorInitial, model.editorActions);
  const view = useDerive(state, model.editorView);
  const saved = useDerive(deps, d => ({ body: d.body }));
  const bold = useRef("button");
  const italic = useRef("button");
  const list = useRef("button");
  const save = useRef("button");
  const revert = useRef("button");
  const body = useRef(Island);

  html(
    <div class="editor">
      <div class="toolbar" role="toolbar" aria-label="書式">
        <button type="button" ref={bold} aria-pressed={state.bind.bold} aria-label="太字"><b>B</b></button>
        <button type="button" ref={italic} aria-pressed={state.bind.italic} aria-label="斜体"><i>I</i></button>
        <button type="button" ref={list} aria-pressed={state.bind.list}>箇条書き</button>
        <span class="status">{view.bind.status}</span>
        <button type="button" ref={revert} disabled={view.bind.clean}>戻す</button>
        <button type="button" ref={save} disabled={view.bind.clean}>保存</button>
      </div>
      <Island ref={body} class="body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="本文" />
    </div>
  );

  css`
    :scope { border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
    .toolbar { display: flex; gap: 4px; align-items: center; padding: 6px; border-bottom: 1px solid var(--border); background: var(--surface); }
    .toolbar button { min-width: 32px; }
    .toolbar button[aria-pressed="true"] { background: var(--accent, #2563eb); color: white; }
    .status { margin-left: auto; margin-right: 8px; color: var(--muted); font-size: 12px; }
    .body { min-height: 160px; padding: 10px 12px; outline: none; line-height: 1.7; }
    .body:empty::before { content: "本文を書く"; color: var(--muted); }
    .body p { margin: 0 0 8px; }
  `;

  connect(({ use, signal }) => {
    const el = use(body);   // 島:生の要素。中は自由に書いてよい
    const { commit } = use(deps);
    const current = use(state);
    const act = use(actions);

    const load = (html: string) => {
      el.innerHTML = sanitize(html);
      act.clean(countChars(el));
    };
    load(use(deps).body);

    // 外 → 島:保存した本文が変わったら(保存した値の読み込みなど)、未保存の変更がなければ入れ直す
    use(saved).subscribe(({ body: next }) => {
      if (!current.get().dirty && sanitize(next) !== el.innerHTML) load(next);
    }, { signal });

    // 島 → 外:中身は島に置いたまま、文字数と書式だけを状態に入れる
    el.addEventListener("input", () => act.edited(countChars(el)), { signal });
    const readFormat = () => act.format({
      bold: document.queryCommandState("bold"),
      italic: document.queryCommandState("italic"),
      list: document.queryCommandState("insertUnorderedList"),
    });
    document.addEventListener("selectionchange", () => {
      const selection = document.getSelection();
      if (selection?.anchorNode && el.contains(selection.anchorNode)) readFormat();
    }, { signal });

    // 書式のボタン:押しても選択範囲を失わないように、mousedown の既定の動作を止める
    for (const [button, command] of [[bold, "bold"], [italic, "italic"], [list, "insertUnorderedList"]] as const) {
      const handle = use(button);
      handle.addEventListener("mousedown", event => event.preventDefault(), { signal });
      handle.addEventListener("click", () => {
        el.focus();
        document.execCommand(command);   // 島の中の DOM は、ブラウザが書き換える
        readFormat();
        act.edited(countChars(el));
      }, { signal });
    }

    // 確定:島の中身を読んで、依存の関数で親の状態に入れる
    const doSave = () => {
      commit(sanitize(el.innerHTML));
      act.clean(countChars(el));
    };
    use(save).addEventListener("click", doSave, { signal });
    use(revert).addEventListener("click", () => load(use(deps).body), { signal });
    el.addEventListener("keydown", event => {
      if ((event.metaKey || event.ctrlKey) && event.key === "s") { event.preventDefault(); doSave(); }
    }, { signal });
  });
});

/** 保存した本文を読むだけで表示する。HTML の文字列は束縛では描けないので、これも島に入れる */
export const Preview = Stanza(({ useNeeds, useDerive, useRef, html, css, connect }: StanzaTools<{ body: string }>) => {
  const deps = useNeeds();
  const view = useDerive(deps, d => ({ body: d.body }));
  const out = useRef(Island);

  html(
    <div class="preview">
      <Island ref={out} class="out" />
    </div>
  );

  css`
    :scope { padding: 10px 12px; border: 1px dashed var(--border); border-radius: 8px; line-height: 1.7; }
    .out p { margin: 0 0 8px; }
  `;

  connect(({ use, signal }) => {
    const el = use(out);
    el.innerHTML = sanitize(use(deps).body);
    use(view).subscribe(({ body }) => { el.innerHTML = sanitize(body); }, { signal });
  });
});

/** 本文の持ち主。編集欄を条件で置き、保存した本文を localStorage に書く */
export const Note = Stanza(({ useState, useDerive, html, css, connect }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, st => ({ toggle: st.open ? "編集欄を閉じる" : "編集欄を開く" }));

  html(
    <section class="note">
      <div class="bar">
        <button type="button" onClick={actions.toggle} aria-expanded={state.bind.open}>{view.bind.toggle}</button>
      </div>
      {state.bind.open && <Editor body={state.bind.body} commit={actions.commit} />}
      <h2>保存した内容</h2>
      <Preview body={state.bind.body} />
    </section>
  );

  css`
    :scope { display: grid; gap: 10px; }
    h2 { font-size: 14px; margin: 8px 0 0; color: var(--muted); }
  `;

  connect(({ use, signal }) => {
    const store = persisted<string | null>(localStorage, "stanza.rich-text.body", null);
    use(actions).restore(store.read());
    use(state).subscribe(st => store.write(st.body), { signal });
  });
});
