// 実ブラウザで確かめること。happy-dom では再現しない CSS とフォーカスとイベントの振る舞いを、ブラウザごとに見る。
// Vitest のブラウザモードで走らせる(vitest.config.ts)。開発時(DEV)で走るので、@property の確認も動く。

import { beforeAll, expect, test, vi } from "vitest";
import { createRoot, type RootHandle, type Blueprint, type Props, html, css, defineState, defineEach, defineName, defineRef, Island } from "poetic";

let root: RootHandle;
let stage: HTMLElement;

beforeAll(() => {
  // @layer のテスト:レイヤーの外にあるホストアプリの CSS
  const style = document.createElement("style");
  style.textContent = ".page-wins { color: rgb(1, 2, 3); }";
  document.head.append(style);
  stage = document.createElement("div");
  stage.style.width = "400px";
  document.body.append(stage);
  root = createRoot();   // 文書に 1 つだけ。対応ブラウザの判定(assertSupported)もここで通る
});

/** テストごとのマウント先 */
function host(): HTMLElement {
  const el = document.createElement("div");
  stage.append(el);
  return el;
}

/** 開発時の DOM 変更検査が数えた違反の合計 */
function violations(): number {
  const counts = (globalThis as { __stanza?: { violations?: Record<string, number> } }).__stanza?.violations ?? {};
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

test("moveBefore の有無(ないブラウザは insertBefore で動かす)", ({ annotate }) => {
  return annotate(`moveBefore ${"moveBefore" in Element.prototype ? "あり" : "なし"}`);
});

test("CSS 変数のバインディング:書く・変える・外す。inherits: false で子に受け継がれない", () => {
  const api: { set?: (v: number | null) => void } = {};
  const Dot = (): Blueprint => {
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
  root.mount(Dot, place);
  const dot = place.querySelector(".dot") as HTMLElement, kid = place.querySelector(".kid") as HTMLElement;
  expect(getComputedStyle(dot).left, "初期値 0.5").toEqual("50px");
  expect(getComputedStyle(kid).width, "子は初期値 0 のまま(受け継がない)").toEqual("1px");
  api.set!(0.8);
  expect(getComputedStyle(dot).left, "0.8 に変えた後").toEqual("80px");
  api.set!(null);
  expect(getComputedStyle(dot).left, "null で外した後").toEqual("0px");
  expect(!(dot.getAttribute("style") ?? "").includes("--"), `style 属性に変数が残っています: ${dot.getAttribute("style")}`).toBe(true);
});

test("@property:正しい登録は残り、捨てられた登録だけを開発時の確認が通知する", () => {
  const before = violations();
  const Good = (): Blueprint => {
    const g = defineName("g");
    return { view: html(<div style={{ [`--${g}`]: 1 }} />), style: css`@property --${g} { syntax: "<number>"; inherits: false; initial-value: 0; }` };
  };
  const Bad = (): Blueprint => {
    const b = defineName("b");
    // フォントに依存する単位は initial-value に書けない。ブラウザが規則を捨てる
    return { view: html(<div style={{ [`--${b}`]: 1 }} />), style: css`@property --${b} { syntax: "<length>"; inherits: false; initial-value: 1em; }` };
  };
  root.mount(Good, host());
  root.mount(Bad, host());
  const props: { name: string; inherits: boolean }[] = [];
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      const r = rule as CSSRule & { name?: unknown; syntax?: unknown; inherits?: unknown; cssRules?: CSSRuleList };
      if (typeof r.name === "string" && typeof r.syntax === "string" && typeof r.inherits === "boolean") props.push({ name: r.name, inherits: r.inherits });
      if (r.cssRules) walk(r.cssRules);
    }
  };
  for (const sheet of document.adoptedStyleSheets) walk(sheet.cssRules);
  expect(props.some(p => p.name.startsWith("--g") && !p.inherits), `正しい登録が残っていません: ${JSON.stringify(props)}`).toBe(true);
  expect(!props.some(p => p.name.startsWith("--b")), "1em の登録が残っています(捨てられるはず)").toBe(true);
  expect(violations() - before, "通知した数").toEqual(1);
});

test("@scope:自分の要素とフォームの部品に効き、子のスタンザの中身には効かない(ルート要素は親が配置できる)", () => {
  const Child = (): Blueprint => ({ view: html(<div class="child-root"><p class="child">子</p></div>) });
  const Parent = (): Blueprint => ({
    view: html(<div><p class="own">親</p><textarea /><input /><Child /></div>),
    style: css`
      p, textarea, input, div { border-top: 4px solid; }
    `,
  });
  const place = host();
  root.mount(Parent, place);
  const width = (selector: string) => getComputedStyle(place.querySelector(selector)!).borderTopWidth;
  expect(width(".own"), "自分の <p>").toEqual("4px");
  expect(width("textarea"), "<textarea>(Safari 26.0〜26.3 では効かない)").toEqual("4px");
  expect(width("input"), "<input>(Safari 26.0〜26.3 では効かない)").toEqual("4px");
  expect(width(".child-root"), "子のスタンザのルート要素(親が配置できる)").toEqual("4px");
  expect(width(".child"), "子のスタンザの中の <p>").toEqual("0px");
});

test("@layer:ホストアプリの CSS(レイヤーの外)は、詳細度に関係なくスタンザの CSS に勝つ", () => {
  const Styled = (): Blueprint => ({
    view: html(<div><span class="page-wins x">文字</span></div>),
    style: css`.x.page-wins.page-wins.page-wins { color: rgb(9, 9, 9); }`,
  });
  const place = host();
  root.mount(Styled, place);
  expect(getComputedStyle(place.querySelector(".x")!).color, "文字の色(ホストアプリの .page-wins)").toEqual("rgb(1, 2, 3)");
});

test("css.island:型セレクタで始まる入れ子の規則が Island の中に効く(CSS の入れ子)", () => {
  const Host = (): Blueprint => {
    const body = defineRef(Island);
    return {
      view: html(<div><Island ref={body} class="body" /></div>),
      style: [css`.body { min-height: 1px; }`, css.island`div.inside { border-top: 3px solid; }`],
    };
  };
  const place = host();
  root.mount(Host, place);
  const island = place.querySelector("[data-island]")!;
  const inside = document.createElement("div");   // Island の中は外のライブラリが書く
  inside.className = "inside";
  island.append(inside);
  expect(getComputedStyle(inside).borderTopWidth, "Island の中の div.inside").toEqual("3px");
});

test("一覧の行:行ごとの CSS 変数が並べ替えでも行に付いて回り、フォーカスが残る", () => {
  type Item = { id: string; x: number };
  const api: { set?: (items: Item[]) => void } = {};
  const Rows = (): Blueprint => {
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
  root.mount(Rows, place);
  api.set!([{ id: "a", x: 10 }, { id: "b", x: 20 }, { id: "c", x: 30 }]);
  const rowsNow = () => [...place.querySelectorAll("li")];
  const [a, b, c] = rowsNow();
  expect(rowsNow().map(li => getComputedStyle(li).marginLeft), "最初の位置").toEqual(["10px", "20px", "30px"]);
  b!.querySelector("input")!.focus();
  api.set!([{ id: "c", x: 30 }, { id: "a", x: 10 }, { id: "b", x: 20 }]);
  expect(rowsNow().map(li => li.getAttribute("data-key")), "並べ替えた順").toEqual(["c", "a", "b"]);
  expect(rowsNow()[0] === c && rowsNow()[1] === a && rowsNow()[2] === b, "行の要素が作り直されました").toBe(true);
  expect(rowsNow().map(li => getComputedStyle(li).marginLeft), "並べ替えた後の位置").toEqual(["30px", "10px", "20px"]);
  expect(document.activeElement === b!.querySelector("input"), "動かした行の入力欄からフォーカスが外れました").toBe(true);
});

test("イベントの委譲:バブリングしない toggle と scroll が届く", async () => {
  const Ev = (): Blueprint => {
    const [state, actions] = defineState({ toggled: 0, scrolled: 0 }, {
      toggle: s => ({ ...s, toggled: s.toggled + 1 }),
      scroll: s => ({ ...s, scrolled: s.scrolled + 1 }),
    });
    return {
      view: html(
        <div>
          <details ontoggle={actions.toggle}><summary>開く</summary>中身</details>
          <div class="scroller" onscroll={actions.scroll}><div class="tall" /></div>
          <output class="t">{state.bind.toggled}</output>
          <output class="s">{state.bind.scrolled}</output>
        </div>
      ),
      style: css`.scroller { height: 20px; overflow: auto; } .tall { height: 200px; }`,
    };
  };
  const place = host();
  root.mount(Ev, place);
  (place.querySelector("details") as HTMLDetailsElement).open = true;
  await vi.waitFor(() => expect(place.querySelector(".t")!.textContent, "toggle を受けた数").toBe("1"));
  (place.querySelector(".scroller") as HTMLElement).scrollTop = 50;   // scroll は次の描画の更新で起きる
  await vi.waitFor(() => expect(place.querySelector(".s")!.textContent, "scroll を受けた数").not.toBe("0"));
});

test("Island の setHTML は、実ブラウザでも危険なものだけを消し、class と img は残す", () => {
  let island: { setHTML(html: string): void; setTrustedHTML(html: never, options?: { sanitize?: boolean }): void; innerHTML: string } | undefined;
  const S = (): Blueprint => {
    const body = defineRef(Island);
    return { view: html(<div><Island ref={body} /></div>), connect: ({ use }) => { island = use(body); } };
  };
  root.mount(S, host());
  island!.setHTML(`<p onclick="x()" class="a">本文<script>1</script><a href="java&#9;script:1">a</a><img src="x" onerror="y()"><iframe></iframe><style>p{}</style><svg><a><animate attributeName="href" values="javascript:1"/></a></svg></p>`);
  // animate 自体は残りうるが、href を書き換える形(attributeName)は残らない(ブラウザは外す。フォールバックは要素ごと消す)
  expect(island!.innerHTML).not.toMatch(/<script|<iframe|<style|onclick|onerror|attributeName|href="javascript/i);
  expect(island!.innerHTML).toMatch(/class="a"/);
  expect(island!.innerHTML).toMatch(/<img src="x">/);
  island!.setTrustedHTML('<b onclick="x()">t</b>' as never, { sanitize: false });
  expect(island!.innerHTML).toBe('<b onclick="x()">t</b>');
});

test("<svg> の中の一覧:行が SVG の要素として描かれ、追加・並べ替え・行の中のイベントが動く(行がスタンザでも)", () => {
  type Dot = { id: string; x: number };
  const picked: string[] = [];
  let set!: (dots: Dot[]) => void;
  const Mark = (props: Props<{ x: number }>): Blueprint => ({ view: html(<g><rect class="mark" x={props.bind.x} width="10" height="10" /></g>) });
  const S = (): Blueprint => {
    const [state, actions] = defineState({ dots: [{ id: "a", x: 0 }, { id: "b", x: 20 }] as Dot[] }, {
      set: (_s, dots: Dot[]) => ({ dots }),
      pick: (s, id: string) => { picked.push(id); return s; },
    });
    const dots = defineEach(state, s => s.dots, d => d.id);
    const marks = defineEach(state, s => s.dots, d => d.id);
    return {
      view: html(
        <svg width="100" height="40">
          <g class="dots">{dots.map(d => <g><rect class="dot" x={d.bind.x} width="10" height="10" onpointerup={actions.pick.with(d.bind.id)} /></g>)}</g>
          <g class="marks">{marks.map(d => <Mark x={d.bind.x} />)}</g>
        </svg>
      ),
      connect: ({ use }) => { set = use(actions).set; },
    };
  };
  const place = host();
  root.mount(S, place);
  const a = place.querySelector(".dot")!;
  set([{ id: "c", x: 40 }, { id: "b", x: 20 }, { id: "a", x: 0 }]);
  for (const selector of [".dot", ".mark"]) {
    const rects = [...place.querySelectorAll(selector)];
    expect(rects.map(r => r.getAttribute("x"))).toEqual(["40", "20", "0"]);
    // SVG の要素として描かれていれば、レイアウトの幅がある
    for (const r of rects) {
      expect(r).toBeInstanceOf(SVGRectElement);
      expect(r.getBoundingClientRect().width).toBe(10);
    }
  }
  expect(place.querySelectorAll(".dot")[2]).toBe(a);
  place.querySelector(".dot")!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  expect(picked).toEqual(["c"]);
});

test("<math> の中の一覧:行が MathML の要素として作られる", () => {
  const S = (): Blueprint => {
    const [state] = defineState({ items: [{ id: "x" }, { id: "y" }] }, {});
    const items = defineEach(state, s => s.items, i => i.id);
    return { view: html(<math><mrow>{items.map(i => <mi>{i.bind.id}</mi>)}</mrow></math>) };
  };
  const place = host();
  root.mount(S, place);
  const cells = [...place.querySelectorAll("mi")];
  expect(cells.map(c => c.textContent)).toEqual(["x", "y"]);
  for (const c of cells) expect(c.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
});
