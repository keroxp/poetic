import { stanza, html } from "poetic";
import { describeRoot } from "../../../examples/support.ts";

/** <html> に書かれた data-* を表示する。モジュールは互いを知らず、属性だけを見る。 */
export const DomView = stanza(({ useState }) => {
  const [state, actions] = useState({ text: "" }, { show: (_, text: string) => ({ text }) });

  return {
    view: html(
      <pre class="dom-view" data-dom-view>{state.bind.text}</pre>
    ),
    connect: ({ use, signal }) => {
      const live = use(actions);
      const show = () => live.show(describeRoot());
      const observer = new MutationObserver(show);
      observer.observe(document.documentElement, { attributes: true });
      signal.addEventListener("abort", () => observer.disconnect(), { once: true });
      show();
    },
  };
});
