import { type StanzaDefinition, html, css, Island, type Props, defineStore, defineDerived, defineRef, defineEach, defineState, defineCommand } from "poetic";
import { Compartment, EditorSelection, EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, undo } from "@codemirror/commands";
import * as model from "./editors.model.ts";
import { editorsStore } from "./editors.store.ts";
import * as commands from "./editors.commands.ts";

// ---- CodeMirror の側 ----
// CodeMirror が挿すスタイル(基本のテーマと EditorView.theme)はレイヤーの外にあるので、レイヤー poetic に入るスタンザの css`…` では
// 勝てない。中の見た目は css.island`…` に書く。島の要素の下に入れ子にしてレイヤーの外に置くので、CodeMirror の規則と詳細度で勝負になる
// (島の要素の分だけ属性 1 つ重い)。色は CSS 変数で渡すので、ページのテーマ(shared.css)にそのまま追従する。
// 2 つのエディタで同じ見た目を使うので、断片を 1 つ作って両方の style に並べる。
const editorLook = css.island`
  .cm-editor { height: 100%; color: var(--text); background-color: var(--paper); }
  .cm-editor.cm-focused { outline: none; }
  .cm-scroller { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; line-height: 1.6; }
  .cm-gutters { background-color: var(--surface); color: var(--muted); border-right: 1px solid var(--border); }
  .cm-activeLine, .cm-activeLineGutter { background-color: var(--accent-soft); }
  .cm-editor.cm-focused .cm-cursor { border-left-color: var(--accent); }
`;

// 選択範囲の色は、CodeMirror の基本のテーマが重いセレクタ(.cm-focused > .cm-scroller > .cm-selectionLayer …)で決めているので、
// 詳細度で張り合わず、CodeMirror のテーマの仕組み(EditorView.theme)で書く。theme() はクラス名を払い出すだけで DOM に触らない
// (挿すのは最初の EditorView を作るとき)。定義ごとに 1 回だけ作る。
const theme = EditorView.theme({
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "color-mix(in srgb, var(--accent) 25%, transparent)" },
});

/** 選択範囲を ** で囲む(Markdown の太字) */
function bold(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  view.dispatch(view.state.changeByRange(range => ({
    changes: [{ from: range.from, insert: "**" }, { from: range.to, insert: "**" }],
    range: EditorSelection.range(range.from + 2, range.to + 2),
  })));
  return true;
}

/** カーソルの行の見出しを 1 段深くする(なければ # を付ける。6 段の次は外す) */
function heading(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const m = /^(#{1,6})\s/.exec(line.text);
  const insert = !m ? "# " : m[1]!.length >= 6 ? "" : "#".repeat(m[1]!.length + 1) + " ";
  view.dispatch({ changes: { from: line.from, to: line.from + (m ? m[0].length : 0), insert } });
  return true;
}

// 読み取り専用は EditorState.readOnly だけにする。EditorView.editable.of(false) まで付けると中身が contenteditable="false" になって
// フォーカスを受けず、focusin で「アクティブなエディタ」を切り替えられなくなる(選択やコピーもできなくなる)
const readOnlyExtension = (on: boolean): Extension => EditorState.readOnly.of(on);

function statsOf(state: EditorState, saved: string): model.Stats {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const text = state.doc.toString();
  return {
    chars: [...text.replace(/\s/g, "")].length,
    lines: state.doc.lines,
    line: line.number,
    col: head - line.from + 1,
    dirty: text !== saved,
    headings: model.headingsOf(text),
  };
}

// ---- スタンザ ----

interface PaneProps {
  id: string;
  title: string;
  saved: string;
  revision: number;
  dirty: boolean;
  current: boolean;
  first: boolean;
  only: boolean;
  readOnly: boolean;
  focus: (id: string) => void;
  report: (change: { id: string; stats: model.Stats }) => void;
  commit: (change: { id: string; text: string }) => void;
  revert: (id: string) => void;
  close: (id: string) => void;
  moveLeft: (id: string) => void;
}

/**
 * 1 枚のエディタ。CodeMirror の EditorView は島の中に connect で作り、signal が切れたら destroy する。
 * 本文はエディタが持つ。状態に入れるのは、読んだ結果(report)と保存した本文(commit)だけ。
 * 状態からエディタへは、revision(本文を入れ直す)と readOnly を subscribe で受けて dispatch する。
 * 書式バーとアウトラインからの命令(太字、行へ移る)は、状態を経ずに命令(createCommand)で受け、自分がアクティブなときだけ実行する。
 */
export const EditorPane = (props: Props<PaneProps>): StanzaDefinition => {
  // 状態 → エディタの経路。この 2 つが変わったときだけ subscribe が呼ばれる(report で stats が変わっても呼ばれない)
  const sync = defineDerived(props, p => ({ revision: p.revision, readOnly: p.readOnly }));
  const boldCommand = defineCommand(commands.bold);
  const headingCommand = defineCommand(commands.heading);
  const undoCommand = defineCommand(commands.undoEdit);
  const jumpCommand = defineCommand(commands.jump);
  const view = defineDerived(props, p => ({ mark: p.dirty ? "●" : "" }));
  const save = defineRef("button");
  const body = defineRef(Island);

  return {
    view: html(
      // focusin は島の中(CodeMirror の contenteditable)から泡立ってくるので、委譲の宣言で受けられる
      <section class="pane" data-current={props.bind.current} onFocusIn={props.focus.with(props.bind.id)}>
        <header>
          <span class="title">{props.bind.title}</span>
          <span class="mark" aria-label="未保存">{view.bind.mark}</span>
          <button type="button" ref={save} disabled={props.bind.dirty.not()}>保存</button>
          <button type="button" onClick={props.revert.with(props.bind.id)} disabled={props.bind.dirty.not()}>戻す</button>
          <button type="button" onClick={props.moveLeft.with(props.bind.id)} disabled={props.bind.first} aria-label="左へ">←</button>
          <button type="button" onClick={props.close.with(props.bind.id)} disabled={props.bind.only} aria-label="閉じる">×</button>
        </header>
        <Island ref={body} class="body" />
      </section>
    ),
    style: [css`
      :scope { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
      :scope[data-current="true"] { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
      header { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; padding: 4px 6px; background: var(--surface); border-bottom: 1px solid var(--border); font-size: 13px; }
      header button { padding: 0 8px; }
      .title { font-weight: 600; }
      .mark { color: var(--accent); margin-right: auto; }
      /* 島そのものの箱はここに、中(.cm-editor から下)の見た目は editorLook(css.island)に書く */
      .body { height: 260px; }
    `, editorLook],
    connect: ({ use, signal, unsafeElement }) => {
      // 島の生の要素を CodeMirror に渡す。中の DOM は CodeMirror が作り、書き換える(見張りは島の中を数えない)
      const el = unsafeElement(use(body));
      const p = use(props);   // 読むたびに今の値を引く
      const id = p.id;
      const readOnly = new Compartment();
      const doSave = (v: EditorView) => { p.commit({ id, text: v.state.doc.toString() }); return true; };

      const editor = new EditorView({
        parent: el,
        state: EditorState.create({
          doc: p.saved,
          extensions: [
            lineNumbers(), history(), drawSelection(), highlightActiveLine(), EditorView.lineWrapping, theme,
            readOnly.of(readOnlyExtension(p.readOnly)),
            // 自分のキー操作は既定のキー割り当てより先に。Mod-s は既定の動作(ページの保存)を止める
            Prec.high(keymap.of([{ key: "Mod-s", run: doSave, preventDefault: true }, { key: "Mod-b", run: bold }])),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            // エディタ → 状態:結果だけをアクションで入れる。この中(CodeMirror の更新の最中)で、
            // 状態からエディタへ戻す dispatch が起きないようにする(report では sync の 2 つが変わらない)
            EditorView.updateListener.of(update => {
              if (update.docChanged || update.selectionSet) p.report({ id, stats: statsOf(update.state, p.saved) });
            }),
          ],
        }),
      });
      signal.addEventListener("abort", () => editor.destroy(), { once: true });
      p.report({ id, stats: statsOf(editor.state, p.saved) });

      use(save).addEventListener("click", () => doSave(editor), { signal });

      // 状態 → エディタ
      let last = { revision: p.revision, readOnly: p.readOnly };
      use(sync).subscribe(({ revision, readOnly: ro }) => {
        if (revision !== last.revision) {
          // 保存した本文を入れ直す(戻す、差し替える)。updateListener が結果を入れ直す
          editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: p.saved } });
        }
        if (ro !== last.readOnly) editor.dispatch({ effects: readOnly.reconfigure(readOnlyExtension(ro)) });
        last = { revision, readOnly: ro };
      }, { signal });

      // 命令:全エディタが受け、自分がアクティブなときだけ実行する(宛先は受ける側が決める)
      const whenCurrent = (run: () => void) => () => { if (p.current) { run(); editor.focus(); } };
      use(boldCommand).handle(whenCurrent(() => bold(editor)), { signal });
      use(headingCommand).handle(whenCurrent(() => heading(editor)), { signal });
      use(undoCommand).handle(whenCurrent(() => undo(editor)), { signal });
      use(jumpCommand).handle(n => whenCurrent(() => {
        const line = editor.state.doc.line(Math.min(n, editor.state.doc.lines));
        editor.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
      })(), { signal });
    },
  };
};

/** エディタを並べる一覧。ストアを読み、行(EditorPane)に props で渡す。行は defineStore しない */
export const Workbench = (): StanzaDefinition => {
  const ed = defineStore(editorsStore);
  const panes = defineEach(ed, model.rows, row => row.id);

  return {
    view: html(
      <div class="panes">
        {panes.map(row => (
          <EditorPane
            id={row.bind.id} title={row.bind.title} saved={row.bind.saved} revision={row.bind.revision}
            dirty={row.bind.dirty} current={row.bind.current} first={row.bind.first} only={row.bind.only}
            readOnly={ed.bind.readOnly}
            focus={ed.actions.focus} report={ed.actions.report} commit={ed.actions.commit} revert={ed.actions.revert}
            close={ed.actions.close} moveLeft={ed.actions.moveLeft}
          />
        ))}
      </div>
    ),
    style: css`
      :scope { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
    `,
  };
};

/** 書式バー:アクティブなエディタに命令を送る。どのエディタが実行するかは、受けたエディタが決める */
export const FormatBar = (): StanzaDefinition => {
  const ed = defineStore(editorsStore);
  const boldCommand = defineCommand(commands.bold);
  const headingCommand = defineCommand(commands.heading);
  const undoCommand = defineCommand(commands.undoEdit);
  return {
    view: html(
      <div class="format" role="toolbar" aria-label="書式">
        <button type="button" onClick={boldCommand.send} disabled={ed.bind.readOnly}><b>B</b></button>
        <button type="button" onClick={headingCommand.send} disabled={ed.bind.readOnly}>見出し</button>
        <button type="button" onClick={undoCommand.send} disabled={ed.bind.readOnly}>取り消し</button>
        <button type="button" onClick={ed.actions.replace.with({ id: ed.bind.activeId, text: "# 差し替えた本文\n\nストアから入れ直した。\n" })} disabled={ed.bind.readOnly}>差し替え</button>
        <button type="button" onClick={ed.actions.toggleReadOnly} aria-pressed={ed.bind.readOnly}>読み取り専用</button>
        <span class="sep"></span>
        <button type="button" onClick={ed.actions.split}>分割</button>
        <button type="button" onClick={ed.actions.toggleScratch} aria-pressed={ed.bind.scratchOpen}>下書き</button>
      </div>
    ),
    style: css`
      :scope { display: flex; gap: 6px; align-items: center; margin-bottom: 8px; }
      .sep { flex: 1; }
    `,
  };
};

/** ステータスバー:アクティブなエディタの位置・大きさ・保存の状態 */
export const StatusBar = (): StanzaDefinition => {
  const ed = defineStore(editorsStore);
  const view = defineDerived(ed, model.status);
  return {
    view: html(
      <footer class="status">
        <span class="title">{view.bind.title}</span>
        <span>{view.bind.position}</span>
        <span>{view.bind.size}</span>
        <span>{view.bind.state}</span>
        <span>{view.bind.mode}</span>
        <span class="panes">{view.bind.panes}</span>
      </footer>
    ),
    style: css`
      :scope { display: flex; gap: 16px; padding: 4px 8px; margin-top: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); font-size: 12px; color: var(--muted); }
      .title { color: var(--text); font-weight: 600; }
      .panes { margin-left: auto; }
    `,
  };
};

/** アウトライン:アクティブなエディタの見出し。押すとその行へ移る */
export const Outline = (): StanzaDefinition => {
  const ed = defineStore(editorsStore);
  const headings = defineEach(ed, st => model.activePane(st).stats.headings, h => String(h.line));
  const view = defineDerived(ed, st => ({ empty: model.activePane(st).stats.headings.length === 0 }));
  const jumpCommand = defineCommand(commands.jump);
  return {
    view: html(
      <nav class="outline" aria-label="アウトライン">
        <h2>アウトライン</h2>
        <p hidden={view.bind.empty.not()}>見出しはありません</p>
        <ul>
          {headings.map(row => (
            <li data-depth={row.bind.depth}><button type="button" onClick={jumpCommand.send.with(row.bind.line)}>{row.bind.text}</button></li>
          ))}
        </ul>
      </nav>
    ),
    style: css`
      :scope { font-size: 13px; }
      h2 { font-size: 13px; margin: 0 0 6px; color: var(--muted); }
      p { color: var(--muted); margin: 0; }
      ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
      li[data-depth="2"] { padding-left: 12px; }
      li[data-depth="3"], li[data-depth="4"], li[data-depth="5"], li[data-depth="6"] { padding-left: 24px; }
      button { border: 0; background: none; padding: 1px 4px; text-align: left; width: 100%; }
      button:hover { background: var(--surface); }
    `,
  };
};

/** 条件(present)で置く下書き。外すと signal が切れて EditorView を destroy し、置き直すと空から始まる */
export const Scratch = (): StanzaDefinition => {
  const [state, actions] = defineState({ chars: 0 }, { count: (_st, chars: number) => ({ chars }) });
  const body = defineRef(Island);
  return {
    view: html(
      <section class="scratch">
        <h2>下書き(<span>{state.bind.chars}</span> 文字。閉じると捨てる)</h2>
        <Island ref={body} class="body" />
      </section>
    ),
    style: [css`
      :scope { margin-top: 8px; border: 1px dashed var(--border); border-radius: 8px; overflow: hidden; }
      h2 { font-size: 13px; font-weight: normal; color: var(--muted); margin: 0; padding: 4px 8px; }
      .body { height: 120px; }
    `, editorLook],
    connect: ({ use, signal, unsafeElement }) => {
      const act = use(actions);
      const editor = new EditorView({
        parent: unsafeElement(use(body)),
        state: EditorState.create({
          extensions: [history(), theme, keymap.of([...defaultKeymap, ...historyKeymap]),
            EditorView.updateListener.of(u => { if (u.docChanged) act.count(u.state.doc.length); })],
        }),
      });
      signal.addEventListener("abort", () => editor.destroy(), { once: true });
    },
  };
};
