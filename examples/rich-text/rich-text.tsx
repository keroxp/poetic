import { type StanzaDefinition, html, Island, type IslandElement, css, type Props, defineState, defineRef, defineDerived } from "poetic";
import { persisted } from "../support.ts";
import * as model from "./note.model.ts";

const countChars = (el: IslandElement) => [...(el.textContent ?? "").replace(/\s/g, "")].length;

/**
 * リッチテキストの編集欄。本文は島(contenteditable)の中にあり、ブラウザが構造を作る。
 * ランタイムが描くのは、ツールバーの押下状態と文字数だけ。
 */
export const Editor = (props: Props<{ body: string; commit: (body: string) => void }>): StanzaDefinition => {
  const [state, actions] = defineState(model.editorInitial, model.editorActions);
  const view = defineDerived(state, model.editorView);
  const saved = defineDerived(props, d => ({ body: d.body }));
  const bold = defineRef("button");
  const italic = defineRef("button");
  const list = defineRef("button");
  const save = defineRef("button");
  const revert = defineRef("button");
  const body = defineRef(Island);

  return {
    view: html(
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
    ),
    style: css`
      :scope { border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
      .toolbar { display: flex; gap: 4px; align-items: center; padding: 6px; border-bottom: 1px solid var(--border); background: var(--surface); }
      .toolbar button { min-width: 32px; }
      .toolbar button[aria-pressed="true"] { background: var(--accent, #2563eb); color: white; }
      .status { margin-left: auto; margin-right: 8px; color: var(--muted); font-size: 12px; }
      .body { min-height: 160px; padding: 10px 12px; outline: none; line-height: 1.7; }
      .body:empty::before { content: "本文を書く"; color: var(--muted); }
      .body p { margin: 0 0 8px; }
    `,
    connect: ({ use, signal }) => {
      const el = use(body);   // 島:生の要素。中は自由に書いてよい
      const { commit } = use(props);
      const current = use(state);
      const act = use(actions);

      let shown = "";   // 島に最後に入れた(または保存した)本文。同じなら入れ直さない
      const load = (html: string) => {
        shown = html;
        el.setHTML(html);   // スクリプトになりうるものは、ランタイムが消す
        act.clean(countChars(el));
      };
      load(use(props).body);

      // 外 → 島:保存した本文が変わったら(保存した値の読み込みなど)、未保存の変更がなければ入れ直す
      use(saved).subscribe(({ body: next }) => {
        if (!current.get().dirty && next !== shown) load(next);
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
        shown = el.innerHTML;
        commit(shown);   // 読むのは素のまま。読み込むときに setHTML が消す
        act.clean(countChars(el));
      };
      use(save).addEventListener("click", doSave, { signal });
      use(revert).addEventListener("click", () => load(use(props).body), { signal });
      el.addEventListener("keydown", event => {
        if ((event.metaKey || event.ctrlKey) && event.key === "s") { event.preventDefault(); doSave(); }
      }, { signal });
    },
  };
};

/** 保存した本文を読むだけで表示する。HTML の文字列は束縛では描けないので、これも島に入れる */
export const Preview = (props: Props<{ body: string }>): StanzaDefinition => {
  const view = defineDerived(props, d => ({ body: d.body }));
  const out = defineRef(Island);

  return {
    view: html(
      <div class="preview">
        <Island ref={out} class="out" />
      </div>
    ),
    style: css`
      :scope { padding: 10px 12px; border: 1px dashed var(--border); border-radius: 8px; line-height: 1.7; }
      .out p { margin: 0 0 8px; }
    `,
    connect: ({ use, signal }) => {
      const el = use(out);
      el.setHTML(use(props).body);
      use(view).subscribe(({ body }) => { el.setHTML(body); }, { signal });
    },
  };
};

/** 本文の持ち主。編集欄を条件で置き、保存した本文を localStorage に書く */
export const Note = (): StanzaDefinition => {
  const [state, actions] = defineState(model.initial, model.actions);
  const view = defineDerived(state, st => ({ toggle: st.open ? "編集欄を閉じる" : "編集欄を開く" }));

  return {
    view: html(
      <section class="note">
        <div class="bar">
          <button type="button" onclick={actions.toggle} aria-expanded={state.bind.open}>{view.bind.toggle}</button>
        </div>
        <Editor present={state.bind.open} body={state.bind.body} commit={actions.commit} />
        <h2>保存した内容</h2>
        <Preview body={state.bind.body} />
      </section>
    ),
    style: css`
      :scope { display: grid; gap: 10px; }
      h2 { font-size: 14px; margin: 8px 0 0; color: var(--muted); }
    `,
    connect: ({ use, signal }) => {
      const store = persisted<string | null>(localStorage, "stanza.rich-text.body", null);
      use(actions).restore(store.read());
      use(state).subscribe(st => store.write(st.body), { signal });
    },
  };
};
