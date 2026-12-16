// 実ブラウザで確かめること。happy-dom では再現しない CSS とフォーカスとイベントの振る舞いを、ブラウザごとに見る。
// 開発時(Vite の開発サーバー)で走らせる:@property の確認は開発時だけ動く。

import { type StanzaDefinition, html, css, defineState, defineEach, defineName, defineRef, Island } from "poetic";
import { equal, getRoot, host, ok, test, violations, waitFor } from "./harness.ts";

test("入口の判定(createRoot が通る)", () => {
  getRoot();
  return `moveBefore ${"moveBefore" in Element.prototype ? "あり" : "なし(insertBefore で動かす)"}`;
});

test("CSS 変数の束縛:書く・変える・外す。inherits: false で子に受け継がれない", () => {
  const api: { set?: (v: number | null) => void } = {};
  const Dot = (): StanzaDefinition => {
    const [state, actions] = defineState({ v: 0.5 as number | null }, { set: (_s, v: number | null) => ({ v }) });
    const v = defineName("v");
    return {
      view: html(<div class="box"><div class="dot" style={{ [`--${v}`]: state.bind.v }}><div class="kid" /></div></div>),
      style: css`
        @property --${v} { syntax: "<number>"; inherits: false; initial-value: 0; }
        :scope { position: relative; height: 10px; width: 300px; }
        .dot { position: absolute; left: calc(var(--${v}) * 100px); width: 10px; height: 10px; }
        .kid { width: calc(var(--${v}) * 100px + 1px); height: 1px; }
      `,
      connect: ({ use }) => { const a = use(actions); api.set = x => a.set(x); },
    };
  };
  const place = host();
  getRoot().mount(Dot, place);
  const dot = place.querySelector(".dot") as HTMLElement, kid = place.querySelector(".kid") as HTMLElement;
  equal(getComputedStyle(dot).left, "50px", "初期値 0.5");
  equal(getComputedStyle(kid).width, "1px", "子は初期値 0 のまま(受け継がない)");
  api.set!(0.8);
  equal(getComputedStyle(dot).left, "80px", "0.8 に変えた後");
  api.set!(null);
  equal(getComputedStyle(dot).left, "0px", "null で外した後");
  ok(!(dot.getAttribute("style") ?? "").includes("--"), `style 属性に変数が残っています: ${dot.getAttribute("style")}`);
});

test("@property:正しい登録は残り、捨てられた登録だけを開発時の確認が知らせる", () => {
  const before = violations();
  const Good = (): StanzaDefinition => {
    const g = defineName("g");
    return { view: html(<div style={{ [`--${g}`]: 1 }} />), style: css`@property --${g} { syntax: "<number>"; inherits: false; initial-value: 0; }` };
  };
  const Bad = (): StanzaDefinition => {
    const b = defineName("b");
    // フォントに依存する単位は initial-value に書けない。ブラウザが規則を捨てる
    return { view: html(<div style={{ [`--${b}`]: 1 }} />), style: css`@property --${b} { syntax: "<length>"; inherits: false; initial-value: 1em; }` };
  };
  getRoot().mount(Good, host());
  getRoot().mount(Bad, host());
  const props: { name: string; inherits: boolean }[] = [];
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      const r = rule as CSSRule & { name?: unknown; syntax?: unknown; inherits?: unknown; cssRules?: CSSRuleList };
      if (typeof r.name === "string" && typeof r.syntax === "string" && typeof r.inherits === "boolean") props.push({ name: r.name, inherits: r.inherits });
      if (r.cssRules) walk(r.cssRules);
    }
  };
  for (const sheet of document.adoptedStyleSheets) walk(sheet.cssRules);
  ok(props.some(p => p.name.startsWith("--g") && !p.inherits), `正しい登録が残っていません: ${JSON.stringify(props)}`);
  ok(!props.some(p => p.name.startsWith("--b")), "1em の登録が残っています(捨てられるはず)");
  equal(violations() - before, 1, "知らせた数");
});

test("@scope:自分の要素とフォームの部品に効き、子のスタンザの中身には効かない(根は親が置ける)", () => {
  const Child = (): StanzaDefinition => ({ view: html(<div class="child-root"><p class="child">子</p></div>) });
  const Parent = (): StanzaDefinition => ({
    view: html(<div><p class="own">親</p><textarea /><input /><Child /></div>),
    style: css`
      p, textarea, input, div { border-top: 4px solid; }
    `,
  });
  const place = host();
  getRoot().mount(Parent, place);
  const width = (selector: string) => getComputedStyle(place.querySelector(selector)!).borderTopWidth;
  equal(width(".own"), "4px", "自分の <p>");
  equal(width("textarea"), "4px", "<textarea>(Safari 26.0〜26.3 では効かない)");
  equal(width("input"), "4px", "<input>(Safari 26.0〜26.3 では効かない)");
  equal(width(".child-root"), "4px", "子のスタンザの根(親が置ける)");
  equal(width(".child"), "0px", "子のスタンザの中の <p>");
});

test("@layer:導入先の CSS(レイヤーの外)は、詳細度に関係なくスタンザの CSS に勝つ", () => {
  const Styled = (): StanzaDefinition => ({
    view: html(<div><span class="page-wins x">文字</span></div>),
    style: css`.x.page-wins.page-wins.page-wins { color: rgb(9, 9, 9); }`,
  });
  const place = host();
  getRoot().mount(Styled, place);
  equal(getComputedStyle(place.querySelector(".x")!).color, "rgb(1, 2, 3)", "文字の色(index.html の .page-wins)");
});

test("css.island:型セレクタで始まる入れ子の規則が島の中に効く(CSS の入れ子)", () => {
  const Host = (): StanzaDefinition => {
    const body = defineRef(Island);
    return {
      view: html(<div><Island ref={body} class="body" /></div>),
      style: [css`.body { min-height: 1px; }`, css.island`div.inside { border-top: 3px solid; }`],
    };
  };
  const place = host();
  getRoot().mount(Host, place);
  const island = place.querySelector("[data-island]")!;
  const inside = document.createElement("div");   // 島の中は外のライブラリが書く
  inside.className = "inside";
  island.append(inside);
  equal(getComputedStyle(inside).borderTopWidth, "3px", "島の中の div.inside");
});

test("一覧の行:行ごとの CSS 変数が並べ替えでも行に付いて回り、フォーカスが残る", () => {
  type Item = { id: string; x: number };
  const api: { set?: (items: Item[]) => void } = {};
  const Rows = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: [] as Item[] }, { set: (_s, items: Item[]) => ({ items }) });
    const rows = defineEach(state, s => s.items, item => item.id);
    const x = defineName("x");
    return {
      view: html(<ul>{rows.map(row => <li style={{ [`--${x}`]: row.bind.x }}><input /></li>)}</ul>),
      style: css`
        @property --${x} { syntax: "<number>"; inherits: false; initial-value: 0; }
        li { margin-left: calc(var(--${x}) * 1px); }
      `,
      connect: ({ use }) => { const a = use(actions); api.set = items => a.set(items); },
    };
  };
  const place = host();
  getRoot().mount(Rows, place);
  api.set!([{ id: "a", x: 10 }, { id: "b", x: 20 }, { id: "c", x: 30 }]);
  const rowsNow = () => [...place.querySelectorAll("li")];
  const [a, b, c] = rowsNow();
  equal(rowsNow().map(li => getComputedStyle(li).marginLeft), ["10px", "20px", "30px"], "最初の位置");
  b!.querySelector("input")!.focus();
  api.set!([{ id: "c", x: 30 }, { id: "a", x: 10 }, { id: "b", x: 20 }]);
  equal(rowsNow().map(li => li.getAttribute("data-key")), ["c", "a", "b"], "並べ替えた順");
  ok(rowsNow()[0] === c && rowsNow()[1] === a && rowsNow()[2] === b, "行の要素が作り直されました");
  equal(rowsNow().map(li => getComputedStyle(li).marginLeft), ["30px", "10px", "20px"], "並べ替えた後の位置");
  ok(document.activeElement === b!.querySelector("input"), "動かした行の入力欄からフォーカスが外れました");
});

// scroll は描画の更新の中で起きるので、背面のタブ(実行器は背面で開く)では起きない。委譲が捕獲で受けるかを見るために、泡立たない scroll を送る
test("イベントの委譲:泡立たない toggle と scroll が届く", async () => {
  const Ev = (): StanzaDefinition => {
    const [state, actions] = defineState({ toggled: 0, scrolled: 0 }, {
      toggle: s => ({ ...s, toggled: s.toggled + 1 }),
      scroll: s => ({ ...s, scrolled: s.scrolled + 1 }),
    });
    return {
      view: html(
        <div>
          <details onToggle={actions.toggle}><summary>開く</summary>中身</details>
          <div class="scroller" onScroll={actions.scroll}><div class="tall" /></div>
          <output class="t">{state.bind.toggled}</output>
          <output class="s">{state.bind.scrolled}</output>
        </div>
      ),
      style: css`.scroller { height: 20px; overflow: auto; } .tall { height: 200px; }`,
    };
  };
  const place = host();
  getRoot().mount(Ev, place);
  (place.querySelector("details") as HTMLDetailsElement).open = true;
  await waitFor(() => place.querySelector(".t")!.textContent !== "0", "toggle");
  place.querySelector(".scroller")!.dispatchEvent(new Event("scroll", { bubbles: false }));
  equal(place.querySelector(".s")!.textContent, "1", "scroll を受けた数");
});
