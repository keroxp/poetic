import { Stanza } from "poetic/stanza";
import { describeRoot } from "../../../lib/poetic.ts";

/** 学習用:<html> に書かれた data-* と CSS 変数を表示する。 */
export const DomView = Stanza(({ Refs, html, css, connect }) => {
  const refs = Refs({ view: "pre" });

  html(<pre class="dom-view" ref={refs.view} />);

  css`:scope { grid-column: 1 / -1; }`;

  connect(({ use, signal }) => {
    const { view } = use(refs);
    const show = () => { view.textContent = describeRoot(); };
    const observer = new MutationObserver(show);
    observer.observe(document.documentElement, { attributes: true });
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    show();
  });
});
