import { type Blueprint, html, css, defineState, defineDerived, defineEach, defineRef, defineHandler } from "poetic";

/**
 * イベントの扱いを固定する .on({ prevent, bubble })。
 * - prevent:アクションやハンドラの前に preventDefault する(フォームの送信やリンクの遷移を止める)
 * - bubble:同じ種類のイベントを入れ子で宣言したとき、外側の宣言にもディスパッチする(既定は内側だけ)
 */
export const Events = (): Blueprint => {
  const [state, actions] = defineState(
    {
      memos: [] as { id: string; text: string }[],
      nextId: 1,
      blocked: 0,
      plain: { outer: 0, inner: 0 },
      bubbling: { outer: 0, inner: 0 },
    },
    {
      add: (st, text: string) => ({ ...st, memos: [...st.memos, { id: String(st.nextId), text }], nextId: st.nextId + 1 }),
      block: st => ({ ...st, blocked: st.blocked + 1 }),
      plainOuter: st => ({ ...st, plain: { ...st.plain, outer: st.plain.outer + 1 } }),
      plainInner: st => ({ ...st, plain: { ...st.plain, inner: st.plain.inner + 1 } }),
      bubblingOuter: st => ({ ...st, bubbling: { ...st.bubbling, outer: st.bubbling.outer + 1 } }),
      bubblingInner: st => ({ ...st, bubbling: { ...st.bubbling, inner: st.bubbling.inner + 1 } }),
    },
  );
  const field = defineRef("input");
  const memos = defineEach(state, st => st.memos, memo => memo.id);
  const view = defineDerived(state, st => ({
    blocked: `止めた遷移:${st.blocked} 回`,
    plain: `外側 ${st.plain.outer} / 内側 ${st.plain.inner}`,
    bubbling: `外側 ${st.bubbling.outer} / 内側 ${st.bubbling.inner}`,
    empty: st.memos.length === 0,
  }));

  // 送信は preventDefault してから受ける。入力の値は handler で読んでアクションに渡す(値は状態に反映しない)
  const submit = defineHandler<SubmitEvent>(({ use }) => {
    const input = use(field);
    const text = input.value.trim();
    if (!text) return;
    use(actions).add(text);
    input.value = "";
    input.focus();
  }).on({ prevent: true });

  return {
    view: html(
      <div class="events">
        <section>
          <h2>prevent:フォームの送信とリンクの遷移を止める</h2>
          <form onsubmit={submit}>
            <input type="text" ref={field} placeholder="メモを書いて Enter" aria-label="メモ" />
            <button type="submit">追加</button>
          </form>
          <p class="hint" hidden={view.bind.empty.not()}>送信してもページは再読み込みされず、一覧に足されます。</p>
          <ul>
            {memos.map(memo => <li>{memo.bind.text}</li>)}
          </ul>
          <p><a href="#blocked" onclick={actions.block.on({ prevent: true })}>遷移しないリンク</a> <span class="count">{view.bind.blocked}</span></p>
        </section>
        <section>
          <h2>bubble:入れ子の同じ宣言にディスパッチする</h2>
          <div class="pair">
            <div class="box" onclick={actions.plainOuter}>
              <strong>既定</strong>
              <button type="button" onclick={actions.plainInner}>内側</button>
              <span class="count">{view.bind.plain}</span>
            </div>
            <div class="box" onclick={actions.bubblingOuter}>
              <strong>bubble: true</strong>
              <button type="button" onclick={actions.bubblingInner.on({ bubble: true })}>内側</button>
              <span class="count">{view.bind.bubbling}</span>
            </div>
          </div>
          <p class="hint">内側のボタンを押すと、既定では内側のアクションだけが動き、bubble を付けた側は外側のアクションも動きます。外側の箱の余白を押すと、どちらも外側だけ動きます。</p>
        </section>
      </div>
    ),
    style: css`
      :scope { display: grid; gap: 20px; }
      h2 { margin: 0 0 8px; font-size: 15px; }
      form { display: flex; gap: 8px; }
      form input { flex: 1; font: inherit; padding: 4px 8px; }
      ul { margin: 8px 0; padding-left: 20px; }
      .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .box { display: grid; gap: 8px; justify-items: start; padding: 12px; border: 1px solid var(--border); border-radius: 8px; cursor: pointer; }
      .count, .hint { color: var(--muted); font-size: 13px; }
    `,
  };
};
