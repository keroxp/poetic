import { stanza, html, css, type Props } from "poetic";

interface SummaryProps {
  /** 入力の一覧(既存のコードの store から渡る) */
  items: readonly string[];
  /** 既存のコードの操作 */
  clear: () => void;
  label: string;
}

/** 既存のコードの値を受け取って描くスタンザ。状態は持たず、既存の store を正とする */
export const Summary = stanza(({ useDerive, useEach }, props: Props<SummaryProps>) => {
  const view = useDerive(props, p => ({ count: `${p.items.length} 件`, empty: p.items.length === 0, last: p.items.at(-1) ?? "(まだありません)" }));
  const rows = useEach(props, p => p.items.map((text, i) => ({ id: String(i), text })), row => row.id);

  return {
    view: html(
      <section class="summary">
        <h2>{props.bind.label}</h2>
        <p>件数:<b>{view.bind.count}</b> / 最後の入力:<span class="last">{view.bind.last}</span></p>
        <ol present={view.bind.empty.not()}>
          {rows.map(row => <li>{row.bind.text}</li>)}
        </ol>
        <button type="button" onClick={props.clear} disabled={view.bind.empty}>すべて消す(既存のコードの操作)</button>
      </section>
    ),
    style: css`
      :scope { padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; }
      h2 { margin: 0 0 6px; font-size: 15px; }
      ol { margin: 6px 0; }
    `,
  };
});
