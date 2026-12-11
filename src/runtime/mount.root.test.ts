import { host, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot, defineRef, html, Island, type IslandElement, type Props, type StanzaDefinition } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";

const Title = (props: Props<{ text: string }>): StanzaDefinition =>
  ({ view: html(jsx("h2", { children: props.bind.text })) });

test("ルートの mount で props を渡せ、片方だけ停止できる", () => {
  const place = host();
  const root = track(createRoot());
  const first = root.mount(Title, place, { props: { text: "a" } });
  const second = root.mount(Title, place, { props: { text: "b" } });
  assert.deepEqual([...place.children].map(el => el.textContent), ["a", "b"]);
  first.stop();
  assert.equal(place.firstElementChild, second.element);
  void (() => {
    // @ts-expect-error 必須の props は省けない
    root.mount(Title, place);
    // @ts-expect-error 配置時の型が合わない
    root.mount(Title, place, { props: { text: 1 } });
  });
});

test("スタンザが管理する要素への mount は拒否され、島の要素には置ける", () => {
  let island!: IslandElement;
  const App = (): StanzaDefinition => {
    const ref = defineRef(Island);
    return {
      view: html(jsx("section", { children: [jsx("p", {}), jsx(Island, { ref })] })),
      connect: ({ use }) => { island = use(ref); },
    };
  };
  const root = track(createRoot());
  const app = root.mount(App, host());
  assert.throws(() => root.mount(Title, app.element.querySelector("p")!, { props: { text: "no" } }), /描いた要素の中/);
  const placed = root.mount(Title, island, { props: { text: "yes" } });
  assert.equal(placed.element.textContent, "yes");
  root.stop();
  assert.equal(placed.element.isConnected, false);
});
