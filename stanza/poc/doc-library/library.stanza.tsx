import { Stanza, type StanzaTools } from "poetic/stanza";
import { libraryContext } from "./library.context.ts";
import * as model from "./library-model.ts";

/** 件数と、絞り込みの切り替え。共有状態から計算する */
export const Header = Stanza(({ useContext, useDerive, html, css }) => {
  const lib = useContext(libraryContext);
  const sum = useDerive(lib, model.summary);

  html(
    <div class="lib-header">
      <span><b>{sum.bind.count}</b> 件</span>
      <span>★ <b>{sum.bind.starred}</b></span>
      <button type="button" onClick={lib.actions.add}>追加</button>
      <button type="button" onClick={lib.actions.toggleStarredOnly}>{sum.bind.filterLabel}</button>
    </div>
  );

  css`
    :scope { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; }
    button:first-of-type { margin-left: auto; }
  `;
});

/** 一覧の行。項目ごと(doc)受け取り、その欄を束縛する。印と選択は共有状態のアクション */
export const DocRow = Stanza(({ useItem, useContext, useDerive, html, css }) => {
  const item = useItem<model.Row>();
  const lib = useContext(libraryContext);
  const view = useDerive(item, row => ({ star: row.doc.starred ? "★" : "☆", tags: row.doc.tags.join(", ") }));

  html(
    <li class="row" data-selected={item.bind.selected}>
      <button type="button" class="star" aria-label="印" onClick={lib.actions.toggleStar.with(item.bind.id)}>{view.bind.star}</button>
      <button type="button" class="title" onClick={lib.actions.select.with(item.bind.id)}>{item.bind.doc.bind.title}</button>
      <span class="tags">{view.bind.tags}</span>
    </li>
  );

  css`
    :scope { display: flex; gap: 6px; align-items: center; padding: 2px 6px; border-radius: 4px; }
    :scope[data-selected="true"] { background: var(--surface); }
    button { border: 0; background: none; padding: 2px 4px; text-align: left; }
    .title { flex: 1; }
    .tags { color: var(--muted); font-size: 12px; }
  `;
});

export const DocList = Stanza(({ useContext, useEach, html, css }) => {
  const lib = useContext(libraryContext);
  const rows = useEach(lib, model.rows, row => row.id);

  html(
    <ul class="list">
      {rows.map(() => <DocRow />)}
    </ul>
  );

  css`
    :scope { list-style: none; margin: 0; padding: 0; max-height: 480px; overflow: auto; border: 1px solid var(--border); border-radius: 6px; }
  `;
});

/** 文書の付帯情報。受け取った文書(props)から計算する。何段か下でも、親の束縛を渡していける */
export const Meta = Stanza(({ useNeeds, useDerive, html, css }: StanzaTools<{ doc: model.Doc | null }>) => {
  const deps = useNeeds();
  const view = useDerive(deps, d => ({ tags: d.doc?.tags.join(", ") ?? "", star: d.doc?.starred ? "付いている" : "なし" }));

  html(
    <dl class="meta">
      <dt>タグ</dt><dd>{view.bind.tags}</dd>
      <dt>印</dt><dd>{view.bind.star}</dd>
      <dt>更新</dt><dd>{deps.bind.doc.bind.updated}</dd>
    </dl>
  );

  css`
    :scope { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; font-size: 13px; margin: 12px 0 0; }
    dt { color: var(--muted); }
    dd { margin: 0; }
  `;
});

interface EditorNeeds {
  doc: model.Doc | null;
  rename: (change: { id: string; title: string }) => void;
}

/** 選んだ文書の編集。文書をオブジェクトごと受け取る。選び直したら、入力欄の値を入れ替える(派生の値を購読) */
export const DocEditor = Stanza(({ useNeeds, useDerive, useRef, html, css, connect }: StanzaTools<EditorNeeds>) => {
  const deps = useNeeds();
  const current = useDerive(deps, d => ({ id: d.doc?.id ?? "", title: d.doc?.title ?? "" }));
  const input = useRef("input");

  html(
    <div class="editor">
      <h2>{deps.bind.doc.bind.title}</h2>
      <label>題名 <input ref={input} /></label>
      <Meta doc={deps.bind.doc} />
    </div>
  );

  css`
    h2 { margin: 0 0 8px; font-size: 18px; }
    input { font: inherit; padding: 4px 6px; border: 1px solid var(--border); border-radius: 4px; }
  `;

  connect(({ use, signal }) => {
    const field = use(input);
    const view = use(current);
    field.value = view.get().title;
    // 文書を選び直したとき(と、題名が確定したとき)に入れ替える。打っている途中には呼ばれない
    view.subscribe(next => { if (field.value !== next.title) field.value = next.title; }, { signal });
    field.addEventListener("change", () => {
      const { id, title } = view.get();
      if (id && field.value !== title) use(deps).rename({ id, title: field.value });
    }, { signal });
  });
});

/** 右側。選んでいる文書を共有状態から計算し、編集のスタンザに束縛で渡す */
export const Detail = Stanza(({ useContext, useDerive, html, css }) => {
  const lib = useContext(libraryContext);
  const cur = useDerive(lib, model.selection);

  html(
    <section class="detail">
      {cur.bind.none ? <p class="empty">選んでいません</p> : <DocEditor doc={cur.bind.doc} rename={lib.actions.rename} />}
    </section>
  );

  css`
    :scope { padding: 12px; border: 1px solid var(--border); border-radius: 6px; }
    .empty { color: var(--muted); }
  `;
});
