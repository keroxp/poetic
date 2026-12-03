import { Stanza } from "poetic/stanza";
import { describeRoot } from "../../../lib/poetic.ts";

/** 学習用:<html> に書かれた data-* と CSS 変数を表示する。 */
export const DomView = Stanza(({ State, Actions, html, css, connect }) => {
  const state = State({ text: "" });
  const actions = Actions(state, { show: (_, text: string) => ({ text }) });

  html(<pre class="dom-view">{state.bind.text}</pre>);

  css`:scope { grid-column: 1 / -1; }`;

  connect(({ use, signal }) => {
    const live = use(actions);
    // <html> を読むだけ。表示は状態に入れて、ランタイムが描く
    const show = () => live.show(describeRoot());
    const observer = new MutationObserver(show);
    observer.observe(document.documentElement, { attributes: true });
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    show();
  });
});
