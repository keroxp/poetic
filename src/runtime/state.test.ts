// 対象:src/runtime/state.ts。状態:アクション、subscribe、インスタンスごとの独立、止めた後。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { captureErrors, click, flush, host, input, track } from "../testing/dom.ts";
import { test } from "node:test";
import { type StanzaDefinition, html, type Props, defineState, defineRef } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

test("同じ参照を返すアクションは、描き直しも subscribe の通知もしない", () => {
  const errors = captureErrors();
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { noop: st => st, inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { id: "noop", onClick: actions.noop, children: "n" }),
        jsx("button", { id: "inc", onClick: actions.inc, children: "i" }),
      ] })),
      connect: ({ use, signal }) => {
        use(state).subscribe(() => { calls++; }, { signal });
      },
    };
  };
  let calls = 0;
  const place = host();
  track(mount(S, place));
  const out = place.querySelector("output")!;
  click(place.querySelector("#noop")!);
  assert.equal(calls, 0);
  click(place.querySelector("#inc")!);
  assert.equal(calls, 1);
  // 描き直されたかは、束縛の先を外から書き換えて、残るかで確かめる
  out.textContent = "手で書いた";
  click(place.querySelector("#noop")!);
  assert.equal(calls, 1);
  assert.equal(out.textContent, "手で書いた");
  click(place.querySelector("#inc")!);
  assert.equal(out.textContent, "2");
  // 手で書き換えたのは意図した違反。見張りは(DEV なら)知らせるが、数は問わない
  errors.restore();
});

test("同じ値の新しいオブジェクトを返したら、描き直して通知する(参照で比べる)", () => {
  let calls = 0;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { again: st => ({ ...st }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.again, children: "a" }),
      ] })),
      connect: ({ use, signal }) => { use(state).subscribe(() => { calls++; }, { signal }); },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(calls, 1);
  assert.equal(text(place, "output"), "0");
});

test("defineState に初期値だけ渡すと例外になる", () => {
  const Bad = (): StanzaDefinition => {
    (defineState as never as (v: object) => void)({ n: 0 });
    return { view: html(jsx("div", {})) };
  };
  assert.throws(() => mount(Bad, host()), /defineState には初期値とアクションを渡します/);
});

test("connect の use(state).get() は今の値を返し、読むだけで set はない", () => {
  let api!: { get(): { n: number }; subscribe: unknown };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 7 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("button", { onClick: actions.inc, children: "+" })),
      connect: ({ use }) => { api = use(state); },
    };
  };
  const place = host();
  track(mount(S, place));
  assert.deepEqual(api.get(), { n: 7 });
  click(place.querySelector("button")!);
  assert.deepEqual(api.get(), { n: 8 });
  // @ts-expect-error use(state) に set はない
  assert.equal(api.set, undefined);
  assert.throws(() => { (api as { set?: unknown }).set = () => {}; });
});

test("subscribe は登録時には呼ばれず、描き終えてから最後の値で呼ばれる", () => {
  const log: string[] = [];
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.inc, children: "+" }),
      ] })),
      connect: ({ use, signal }) => {
        use(state).subscribe(({ n }) => log.push(`${n}@${document.querySelector("output")?.textContent}`), { signal });
        assert.deepEqual(log, []);
      },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["1@1", "2@2"]);
});

test("subscribe の中でアクションを呼んで状態を変えると、入れ子で通知され、DOM は最後の値に揃う", () => {
  const log: number[] = [];
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { set: (_, { n }: { n: number }) => ({ n }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.set.with({ n: 1 }), children: "go" }),
      ] })),
      connect: ({ use, signal }) => {
        const api = use(state);
        const act = use(actions);
        api.subscribe(({ n }) => { log.push(n); if (n === 1) act.set({ n: 2 }); }, { signal });
      },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "2");
  assert.deepEqual(log, [1, 2]);
});

test("subscribe は signal の中断で解除され、返り値の関数でも解除できる", () => {
  const log: string[] = [];
  let ctl!: AbortController;
  let off!: () => void;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("button", { onClick: actions.inc, children: "+" })),
      connect: ({ use }) => {
        ctl = new AbortController();
        use(state).subscribe(() => log.push("signal"), { signal: ctl.signal });
        off = use(state).subscribe(() => log.push("off"));
      },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["signal", "off"]);
  ctl.abort();
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["signal", "off", "off"]);
  off();
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["signal", "off", "off"]);
});

test("connect から use(actions) でアクションを呼ぶと、DOM が同期で変わる", () => {
  const seen: Array<[string | null, number]> = [];
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { add: (st, by: number) => ({ n: st.n + by }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { children: "x" }),
      ] })),
      connect: ({ use, signal }) => {
        const act = use(actions);
        place.querySelector("button")!.addEventListener("click", () => {
          act.add(5);
          seen.push([place.querySelector("output")!.textContent, use(state).get().n]);
        }, { signal });
      },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "5");
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "10");
  assert.deepEqual(seen, [["5", 5], ["10", 10]]);
});

test("1 つのイベントでアクションを何度呼んでも、毎回 DOM は揃う", () => {
  const seen: string[] = [];
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { children: "x" }),
      ] })),
      connect: ({ use, signal }) => {
        const act = use(actions);
        place.querySelector("button")!.addEventListener("click", () => {
          for (let i = 0; i < 3; i++) { act.inc(); seen.push(place.querySelector("output")!.textContent!); }
        }, { signal });
      },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.deepEqual(seen, ["1", "2", "3"]);
});

test("defineState を 2 つ書いて同じ名前のアクションがあっても、それぞれ自分の状態を変える(W23)", () => {
  const S = (): StanzaDefinition => {
    const [a, actionsA] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [b, actionsB] = defineState({ n: 100 }, { inc: st => ({ n: st.n + 10 }) });
    return { view: html(jsx("div", { children: [
      jsx("i", { children: a.bind.n }),
      jsx("b", { children: b.bind.n }),
      jsx("button", { id: "a", onClick: actionsA.inc, children: "a" }),
      jsx("button", { id: "b", onClick: actionsB.inc, children: "b" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#a")!);
  assert.deepEqual([text(place, "i"), text(place, "b")], ["1", "100"]);
  click(place.querySelector("#b")!);
  click(place.querySelector("#b")!);
  assert.deepEqual([text(place, "i"), text(place, "b")], ["1", "120"]);
});

test("同じ名前のアクションは connect の use(actions) でも、それぞれ自分の状態につながる(W23)", () => {
  const S = (): StanzaDefinition => {
    const [a, actionsA] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [b, actionsB] = defineState({ n: 100 }, { inc: st => ({ n: st.n + 10 }) });
    return {
      view: html(jsx("div", { children: [jsx("i", { children: a.bind.n }), jsx("b", { children: b.bind.n })] })),
      connect: ({ use }) => { use(actionsB).inc(); use(actionsA).inc(); use(actionsA).inc(); },
    };
  };
  const place = host();
  track(mount(S, place));
  assert.deepEqual([text(place, "i"), text(place, "b")], ["2", "110"]);
});

test("2 つの状態の購読は、変わった方だけ通知される", () => {
  const log: string[] = [];
  const S = (): StanzaDefinition => {
    const [a, actionsA] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [b] = defineState({ m: 0 }, { noop: st => st });
    return {
      view: html(jsx("button", { onClick: actionsA.inc, children: "a" })),
      connect: ({ use, signal }) => {
        use(a).subscribe(() => log.push("a"), { signal });
        use(b).subscribe(() => log.push("b"), { signal });
      },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["a"]);
});

test("同じスタンザの別のインスタンスは、状態を共有しない", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { onClick: actions.inc, children: "+" }),
    ] })) };
  };
  const p1 = host(), p2 = host();
  track(mount(S, p1));
  track(mount(S, p2));
  click(p1.querySelector("button")!);
  click(p1.querySelector("button")!);
  assert.equal(text(p1, "output"), "2");
  assert.equal(text(p2, "output"), "0");
});

test("初期値は定義の中の元オブジェクトと切り離され、インスタンスごとに初期値から始まる", () => {
  const initial = { list: [1] };
  let got!: { list: number[] };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState(initial, { push: st => ({ list: [...st.list, st.list.length + 1] }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.list }),
        jsx("button", { onClick: actions.push, children: "+" }),
      ] })),
      connect: ({ use }) => { got = use(state).get(); },
    };
  };
  const p1 = host();
  track(mount(S, p1));
  assert.notStrictEqual(got, initial);
  assert.notStrictEqual(got.list, initial.list);
  got.list.push(99);   // 状態を直接いじっても、定義の初期値は汚れない
  click(p1.querySelector("button")!);
  assert.deepEqual(initial, { list: [1] });
  const p2 = host();
  track(mount(S, p2));
  assert.equal(text(p2, "output"), "1");
});

test("止めた後のアクションは DOM にも購読にも影響しない", () => {
  let calls = 0;
  let api!: { inc(): void };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc, children: "+" })] })),
      connect: ({ use }) => {
        api = use(actions);
        use(state).subscribe(() => { calls++; });
      },
    };
  };
  const place = host();
  const m = mount(S, place);
  const output = place.querySelector("output")!;
  m.stop();
  api.inc();
  assert.equal(output.textContent, "0");
  assert.equal(calls, 0);
});

test("input の値を state に入れる:connect で input イベントから操作を呼ぶと束縛に反映される", async () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ text: "" }, { set: (_, text: string) => ({ text }) });
    const field = defineRef("input");
    return {
      view: html(jsx("div", { children: [jsx("input", { ref: field }), jsx("output", { children: state.bind.text })] })),
      connect: ({ use, signal, unsafeElement }) => {
        unsafeElement(use(field)).addEventListener("input", e => use(actions).set((e.target as HTMLInputElement).value), { signal });
      },
    };
  };
  const place = host();
  track(mount(S, place));
  input(place.querySelector("input")!, "こんにちは");
  await flush();
  assert.equal(text(place, "output"), "こんにちは");
});

test("同じ名前のアクションを props で子に渡しても、それぞれ元の状態につながる(W23)", () => {
  const Btn = (props: Props<{ bump: () => void }>): StanzaDefinition => {
    return {
      view: html(jsx("button", { onClick: props.bump, children: "b" })),
    };
  };
  const S = (): StanzaDefinition => {
    const [a, actionsA] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [b, actionsB] = defineState({ n: 100 }, { inc: st => ({ n: st.n + 10 }) });
    return { view: html(jsx("div", { children: [
      jsx("i", { children: a.bind.n }),
      jsx("u", { children: b.bind.n }),
      jsx("span", { id: "a", children: jsx(Btn, { bump: actionsA.inc }) }),
      jsx("span", { id: "b", children: jsx(Btn, { bump: actionsB.inc }) }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#a button")!);
  assert.deepEqual([text(place, "i"), text(place, "u")], ["1", "100"]);
  click(place.querySelector("#b button")!);
  assert.deepEqual([text(place, "i"), text(place, "u")], ["1", "110"]);
});
