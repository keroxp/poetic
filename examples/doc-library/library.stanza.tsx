import { Stanza, type StanzaTools } from "poetic/stanza";
import * as model from "./library-model.ts";

interface HeaderNeeds {
  count: number;
  starred: number;
  filterLabel: string;
  add: () => void;
  toggleStarredOnly: () => void;
}

/** 件数と、絞り込みの切り替え。ページが計算した値を束縛で受け取る */
export const Header = Stanza(({ useNeeds, html, css }: StanzaTools<HeaderNeeds>) => {
  const deps = useNeeds();

  html(
    <div class="lib-header">
      <span><b>{deps.bind.count}</b> 件</span>
      <span>★ <b>{deps.bind.starred}</b></span>
      <button type="button" onClick={deps.add}>追加</button>
      <button type="button" onClick={deps.toggleStarredOnly}>{deps.bind.filterLabel}</button>
    </div>
  );

  css`
    :scope { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; }
    button:first-of-type { margin-left: auto; }
  `;
});

interface RowNeeds {
  toggleStar: (id: string) => void;
  select: (id: string) => void;
}

/** 一覧の行。項目ごと(doc)受け取り、その欄を束縛する。印と選択は、一覧が中継したページのアクション */
export const DocRow = Stanza(({ useItem, useNeeds, useDerive, html, css }: StanzaTools<RowNeeds>) => {
  const item = useItem<model.Row>();
  const deps = useNeeds();
  const view = useDerive(item, row => ({ star: row.doc.starred ? "★" : "☆", tags: row.doc.tags.join(", ") }));

  html(
    <li class="row" data-selected={item.bind.selected}>
      <button type="button" class="star" aria-label="印" onClick={deps.toggleStar.with(item.bind.id)}>{view.bind.star}</button>
      <button type="button" class="title" onClick={deps.select.with(item.bind.id)}>{item.bind.doc.bind.title}</button>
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

/** 一覧。行の項目を束縛で受け取り、行に印と選択のアクションを中継する */
export const DocList = Stanza(({ useNeeds, useEach, html, css }: StanzaTools<{ rows: model.Row[] } & RowNeeds>) => {
  const deps = useNeeds();
  const rows = useEach(deps, d => d.rows, row => row.id);

  html(
    <ul class="list">
      {rows.map(() => <DocRow toggleStar={deps.toggleStar} select={deps.select} />)}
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

/** 右側。選んでいる文書を束縛で受け取り、編集のスタンザにそのまま渡す */
export const Detail = Stanza(({ useNeeds, html, css }: StanzaTools<{ doc: model.Doc | null; none: boolean; rename: (change: { id: string; title: string }) => void }>) => {
  const deps = useNeeds();

  html(
    <section class="detail">
      {deps.bind.none ? <p class="empty">選んでいません</p> : <DocEditor doc={deps.bind.doc} rename={deps.rename} />}
    </section>
  );

  css`
    :scope { padding: 12px; border: 1px solid var(--border); border-radius: 6px; }
    .empty { color: var(--muted); }
  `;
});
