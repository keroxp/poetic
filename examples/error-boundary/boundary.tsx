import { type StanzaDefinition, html, css, defineState, defineDerived, defineEach, defineHandler, defineStore } from "poetic";
import { errorStore } from "./errors.store.ts";

/** 例外を投げるスタンザ。投げても、閉じ込められるのはこのスタンザの中だけ。 */
export const Flaky = (): StanzaDefinition => {
  const [state, actions] = defineState({ poisoned: false }, {
    poison: st => ({ ...st, poisoned: true }),
    heal: st => ({ ...st, poisoned: false }),
  });
  // 派生の関数が投げると、描き直しの例外(phase: render)になる。状態は進んでいる
  const view = defineDerived(state, st => {
    if (st.poisoned) throw new Error("派生の計算で失敗しました");
    return { label: "正常" };
  });
  // ハンドラの例外と、返した Promise の拒否は、どちらも phase: event
  const throwSync = defineHandler(() => { throw new Error("イベントの中で投げました"); });
  const rejectAsync = defineHandler(async () => {
    await new Promise(resolve => setTimeout(resolve, 200));
    throw new Error("非同期の処理が拒否されました");
  });

  return {
    view: html(
      <div class="flaky">
        <p>状態:<strong>{view.bind.label}</strong></p>
        <div class="row">
          <button type="button" onClick={throwSync}>イベントで投げる</button>
          <button type="button" onClick={rejectAsync}>Promise を拒否する</button>
          <button type="button" onClick={actions.poison}>描き直しで投げる</button>
          <button type="button" onClick={actions.heal}>直す</button>
        </div>
      </div>
    ),
    style: css`
      .row { display: flex; flex-wrap: wrap; gap: 8px; }
      p { margin: 0 0 8px; }
    `,
  };
};

/** 何も起きていないスタンザ。隣が投げても動き続ける。 */
export const Healthy = (): StanzaDefinition => {
  const [state, actions] = defineState({ count: 0 }, { up: st => ({ ...st, count: st.count + 1 }) });
  const view = defineDerived(state, st => ({ label: `${st.count} 回` }));
  return {
    view: html(
      <div class="healthy">
        <button type="button" onClick={actions.up}>数える</button> <span>{view.bind.label}</span>
      </div>
    ),
  };
};

/** onError に届いた例外の記録。 */
export const ErrorLog = (): StanzaDefinition => {
  const log = defineStore(errorStore);
  const rows = defineEach(log, st => st.entries, entry => entry.id);
  const view = defineDerived(log, st => ({ empty: st.entries.length === 0 }));
  return {
    view: html(
      <div class="log">
        <p class="empty" hidden={view.bind.empty.not()}>まだ例外はありません。</p>
        <ul>
          {rows.map(row => (
            <li>
              <code>{row.bind.stanza}</code> <b>{row.bind.phase}</b> <span>{row.bind.message}</span>
            </li>
          ))}
        </ul>
        <button type="button" onClick={log.actions.clear} hidden={view.bind.empty}>記録を消す</button>
      </div>
    ),
    style: css`
      ul { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 4px; font-size: 13px; }
      .empty { color: var(--muted); margin: 0; }
      b { color: #c62828; }
    `,
  };
};
