// define.ts の単体テスト(DOM を使わない)。render.test.ts が確かめている出力の書式は重ねない。
// バインディング・アクション・デファイナの誤用・ID の振り方・遅延評価・ストアのストアを、公開の形で確かめる。

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ActionRef, applyTest, applyTransform, argBindings, argPath, Binding, collectDefs, createContext, createStore, defOf, dig, html, Island, parsePath, Slot,
  type Def, type PropsHandle, type Blueprint, defineState, defineRef, defineDerived, defineEach, defineName, defineTask, defineStore, defineContext
} from "./define.ts";
import { jsx } from "./jsx-runtime.ts";

const p = () => html(jsx("p", {}));
/** バインディングの所有者になる定義 */
const owner = (): Def => defOf((): Blueprint => ({ view: p() }));
const doc = (...children: unknown[]) => jsx("div", { children });

// ---- Binding ----

test("Binding.path:状態・一覧・派生・props・ストアのソースと、フィールド・入れ子のフィールドを書き分ける", () => {
  const o = owner();
  assert.equal(new Binding(o, "0", "open").path, "0.open");
  assert.equal(new Binding(o, "r0").path, "r0");
  assert.equal(new Binding(o, "d1", "count").path, "d1.count");
  assert.equal(new Binding(o, "n", "doc.title").path, "n.doc.title");
  assert.equal(new Binding(o, "s0", "dirty").path, "s0.dirty");
});

test("Binding.bind:入れ子のフィールドはパスをつなぎ、Symbol のフィールドはバインディングにしない", () => {
  const Child = (props: PropsHandle<{ doc: { meta: { title: string } } }>): Blueprint => {
    const b = props.bind.doc.bind.meta.bind.title;
    assert.equal(b.path, "n.doc.meta.title");
    assert.equal(b.source, "n");
    assert.equal(b.key, "doc.meta.title");
    assert.equal(Reflect.get(props.bind.doc.bind, Symbol.iterator), undefined);
    return { view: p() };
  };
  defOf(Child);
});

test("Binding.is / not:比べた結果のバインディングになり、not を 2 回で元の向きに戻り、値は残る", () => {
  const b = new Binding<string>(owner(), "r0", "kind");
  assert.equal(b.is("doc").path, "r0.kind=%22doc%22");
  assert.equal(b.not().path, "!r0.kind");
  assert.equal(b.is("doc").not().path, "!r0.kind=%22doc%22");
  assert.equal(b.is("doc").not().not().path, "r0.kind=%22doc%22");
  assert.equal(b.not().not().path, "r0.kind");
  assert.deepEqual(b.is("doc").test, { not: false, eq: "doc" });
  // 元のバインディングは変わらない
  assert.equal(b.path, "r0.kind");
  assert.equal(b.test, undefined);
});

test("Binding.is の誤用:比べたバインディングにさらに is を付ける、比べたバインディングのフィールドを読むと例外", () => {
  const b = new Binding<{ a: string }>(owner(), "n", "doc");
  assert.throws(() => (b.is({ a: "" }) as unknown as { is(v: unknown): unknown }).is({ a: "" }), /is\(…\) はバインディングそのものに付けます/);
  assert.throws(() => (b.not() as unknown as { is(v: unknown): unknown }).is("x"), /is\(…\) はバインディングそのものに付けます/);
  assert.throws(() => b.not().bind, /比べたバインディング.*フィールドは読めません/);
  assert.throws(() => (b as unknown as Binding<string>).is("x").bind as unknown, /比べたバインディング.*フィールドは読めません/);
});

test("状態の bind:ないフィールドは例外、あるフィールドはバインディング。defineTask の状態も同じ", () => {
  defOf((): Blueprint => {
    const [state] = defineState({ open: false, n: 0 }, {});
    assert.equal(state.bind.open.path, `0.open`);
    assert.throws(() => Reflect.get(state.bind, "nope"), /状態にキー nope はありません/);
    const task = defineTask(async () => {});
    assert.equal(task.bind.pending.path, "1.pending");
    assert.equal(task.bind.error.path, "1.error");
    assert.throws(() => Reflect.get(task.bind, "done"), /タスクの状態に done はありません/);
    return { view: p() };
  });
});

test("状態の bind:Object.prototype の名前(constructor など)はないフィールドとして例外にする", () => {
  defOf((): Blueprint => {
    const [state] = defineState({ open: false }, {});
    assert.throws(() => Reflect.get(state.bind, "constructor"), /状態にキー constructor はありません/);
    return { view: p() };
  });
});

// ---- parsePath / applyTest / dig ----

test("parsePath:Binding.path をソース・フィールド・比較に読み戻せる", () => {
  const o = owner();
  for (const source of ["0", "r0", "d3", "n", "s2"]) {
    for (const key of [undefined, "x", "doc.title"]) {
      for (const test of [undefined, { not: false, eq: "a" }, { not: true, eq: "a" }, { not: true }, { not: false, eq: 1 }, { not: false, eq: "a.b" }, { not: true, eq: "x=y.z" }] as const) {
        const b = new Binding(o, source, key, test);
        const parsed = parsePath(b.path);
        assert.equal(parsed.source, source, b.path);
        assert.equal(parsed.key, key, b.path);
        assert.deepEqual(parsed.test, test, b.path);
      }
    }
  }
});

test("parsePath:is の値に ＝・空白・日本語・引用符・null・数値・真偽値・空文字が入っても往復できる", () => {
  const o = owner();
  const values: unknown[] = ["a=b", "=", " ", "a b\tc\n", "日本語", "😀", "", '"q"', "a.b", "!x", "100%", "&?#/", null, 0, -1.5, 1e21, true, false];
  for (const eq of values) {
    for (const not of [false, true]) {
      const b = new Binding(o, "r0", "kind", { not, eq });
      const parsed = parsePath(b.path);
      assert.equal(parsed.source, "r0", b.path);
      assert.equal(parsed.key, "kind", b.path);
      assert.deepEqual(parsed.test, { not, eq }, b.path);
      assert.doesNotMatch(b.path, /\s/);
    }
  }
});

test("parsePath:値の比較の結果は applyTest で、バインドした値との === になる", () => {
  const o = owner();
  const read = (b: Binding<any>, raw: unknown) => applyTest(parsePath(b.path), raw);
  const kind = new Binding<string | null>(o, "r0", "kind");
  assert.equal(read(kind.is("日本語"), "日本語"), true);
  assert.equal(read(kind.is("a=b"), "a=b"), true);
  assert.equal(read(kind.is(null), null), true);
  assert.equal(read(kind.is(null), undefined), false);
  assert.equal(read(kind.is("a=b").not(), "a=b"), false);
});

test("parsePath:undefined を is に渡しても往復できる", () => {
  const b = new Binding<string | undefined>(owner(), "0", "x").is(undefined);
  assert.doesNotThrow(() => parsePath(b.path));
});

test("applyTest:テストなしは生の値、is は厳密等価、not だけは真偽を反転、not と is は等価の否定", () => {
  assert.equal(applyTest({}, 5), 5);
  assert.equal(applyTest({ test: undefined }, "x"), "x");
  assert.equal(applyTest({ test: { not: false, eq: 1 } }, 1), true);
  assert.equal(applyTest({ test: { not: false, eq: 1 } }, "1"), false);
  assert.equal(applyTest({ test: { not: false, eq: null } }, undefined), false);
  assert.equal(applyTest({ test: { not: false, eq: undefined } }, undefined), true);
  assert.equal(applyTest({ test: { not: true } }, 0), true);
  assert.equal(applyTest({ test: { not: true } }, "x"), false);
  assert.equal(applyTest({ test: { not: true } }, undefined), true);
  assert.equal(applyTest({ test: { not: true, eq: "a" } }, "a"), false);
  assert.equal(applyTest({ test: { not: true, eq: "a" } }, "b"), true);
});

test("dig:フィールドを下りる。途中が null / undefined なら undefined で止まり、key なしは値そのもの", () => {
  const root = { doc: { title: "t", n: 0, none: null as null }, flat: 1 };
  assert.equal(dig(root, undefined), root);
  assert.equal(dig(null, undefined), null);
  assert.equal(dig(root, "flat"), 1);
  assert.equal(dig(root, "doc.title"), "t");
  assert.equal(dig(root, "doc.n"), 0);
  assert.equal(dig(root, "doc.none"), null);
  assert.equal(dig(root, "doc.none.deeper"), undefined);
  assert.equal(dig(root, "missing.deeper.deepest"), undefined);
  assert.equal(dig(null, "x"), undefined);
  assert.equal(dig(undefined, "x"), undefined);
  assert.equal(dig(null, "x.y"), undefined);
});

// ---- argPath / argBindings ----

test("argBindings:バインディングそのものは 1 つ、名前付きの値はバインディングのフィールドだけを順に拾う", () => {
  const o = owner();
  const a = new Binding(o, "r0", "id");
  const b = new Binding(o, "0", "mode");
  assert.deepEqual(argBindings(a), [a]);
  assert.deepEqual(argBindings({ id: a, k: "x", n: 1, mode: b, z: null, t: true }), [a, b]);
  assert.deepEqual(argBindings({ k: "x", n: 1 }), []);
  assert.deepEqual(argBindings({}), []);
});

test("argPath:バインディングはパスのまま。名前付きの値は {b} / {v} の JSON で、空白を含まず元に戻せる", () => {
  const o = owner();
  assert.equal(argPath(new Binding(o, "r0", "id")), "r0.id");
  assert.equal(argPath(new Binding(o, "r0", "kind").is("a b")), "r0.kind=%22a%20b%22");

  const out = argPath({ id: new Binding(o, "r0", "id"), flag: new Binding(o, "0", "on").not(), mode: "pin", n: 0, ok: false, none: null, ja: "日本語 =&" });
  assert.match(out, /^%7B/);
  assert.doesNotMatch(out, /[\s"{]/);
  assert.deepEqual(JSON.parse(decodeURIComponent(out)), {
    id: { b: "r0.id" }, flag: { b: "!0.on" }, mode: { v: "pin" }, n: { v: 0 }, ok: { v: false }, none: { v: null }, ja: { v: "日本語 =&" },
  });
  assert.equal(argPath({}), "%7B%7D");
});

// ---- ActionRef ----

test("ActionRef:アクションは 番号.名前。defineState を複数書くと番号で分かれる", () => {
  defOf((): Blueprint => {
    const [, a] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [, b] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    assert.equal(a.inc.target, "0.inc");
    assert.equal(b.inc.target, "1.inc");
    assert.equal(a.inc.via, "action");
    assert.equal(a.inc.arg, undefined);
    return { view: p() };
  });
});

test("ActionRef.target:props の関数は @、ストアのアクションは ^、タスクは $task を前に付ける", () => {
  const store = createStore({ initial: { n: 0 }, actions: { add: (state, n: number) => ({ n: state.n + n }) } });
  defOf((props: PropsHandle<{ go: (id: string) => void }>): Blueprint => {
    assert.equal(props.go.target, "@go");
    assert.equal(props.go.via, "need");
    const s = defineStore(store);
    assert.equal(s.actions.add.target, "^0.add");
    assert.equal(s.actions.add.via, "store");
    const t = defineTask(async () => {});
    assert.equal(t.run.target, "$task0");
    // 引数をバインドしても、接頭辞(via)は変わらない
    assert.equal((props.go as unknown as ActionRef<[unknown]>).with(Reflect.get(props.bind, "go") as never).target, "@go");
    return { view: p() };
  });
});

test("ActionRef.with:ストアのアクションと props の関数に引数をバインドしても、接頭辞(^ / @)と名前は残る", () => {
  const store = createStore({ initial: { n: 0 }, actions: { add: (state, n: number) => ({ n: state.n + n }) } });
  defOf((props: PropsHandle<{ go: (id: string) => void }>): Blueprint => {
    const [state] = defineState({ id: "" }, {});
    const s = defineStore(store);
    const add = s.actions.add as unknown as ActionRef<[unknown]>;
    const bound = add.with(state.bind.id);
    assert.equal(bound.target, "^0.add");
    assert.equal(bound.via, "store");
    assert.equal((bound.arg as { path: string }).path, "0.id");
    assert.equal(add.arg, undefined);
    const go = (props.go as unknown as ActionRef<[unknown]>).with(state.bind.id);
    assert.equal(go.target, "@go");
    assert.equal(go.via, "need");
    return { view: p() };
  });
});

// 現在の挙動の固定(spec_gap)。RULES.md に省略可能キーのバインディングの記述は無く、型は許すのに実行時は例外になる。仕様が決まったら見直す。
test("状態の bind:初期値に無いキーは、省略可能な型でも例外。初期値に undefined で書けばバインディングになる(現在の挙動の固定)", () => {
  defOf((): Blueprint => {
    const [absent] = defineState({} as { a?: string }, {});
    assert.throws(() => Reflect.get(absent.bind, "a"), /状態にキー a はありません/);
    const [explicit] = defineState({ a: undefined } as { a?: string }, {});
    assert.equal(explicit.bind.a!.path, "1.a");
    return { view: p() };
  });
});

test("ActionRef.with:バインディングか名前付きの値を渡す。元の参照は変わらず、2 回目は例外", () => {
  defOf((): Blueprint => {
    const [state, actions] = defineState({ id: "" }, { pick: (st, _id: string) => st, open: (st, _a: { id: string; mode: string }) => st });
    const id = state.bind.id;
    const picked = actions.pick.with(id);
    assert.ok(picked instanceof ActionRef);
    assert.equal(picked.name, actions.pick.name);
    assert.equal(picked.owner, actions.pick.owner);
    assert.equal(picked.arg, id);
    assert.equal(actions.pick.arg, undefined);
    const named = actions.open.with({ id: state.bind.id, mode: "pin" });
    assert.deepEqual(Object.keys(named.arg as object), ["id", "mode"]);
    assert.throws(() => (picked as unknown as ActionRef<[string]>).with(state.bind.id), /アクション 0\.pick にはもう引数を渡しています/);
    assert.throws(() => (named as unknown as ActionRef<[{}]>).with({}), /もう引数を渡しています/);
    return { view: p() };
  });
});

test("バインディングは文字列や数値にできない(`${b}`、\"t\" + b、String(b) は例外)。黙って [object Object] にならない", () => {
  defOf((): Blueprint => {
    const [state] = defineState({ title: "a", n: 1 }, {});
    const b = state.bind.title as unknown;
    assert.throws(() => `${b}`, /バインディング\(0\.title\)は値ではないので、文字列や数値にできません/);
    assert.throws(() => "t" + (b as string), /文字列や数値にできません/);
    assert.throws(() => String(b), /文字列や数値にできません/);
    assert.throws(() => +(state.bind.n as unknown as number), /バインディング\(0\.n\)は値ではない/);
    assert.throws(() => `${state.bind.title.is("x")}`, /バインディング\(0\.title=%22x%22\)/);
    // 比べるのは is(…)、等しいかの判定はオブジェクトとしての同一性(文字列にしない)
    assert.equal(state.bind.title === state.bind.title, false);
    return { view: html(jsx("p", {})) };
  });
});

test("ActionRef.with の誤用:バインディングでもフィールドのオブジェクトでもない値、フィールドに書けない値は例外", () => {
  defOf((): Blueprint => {
    const [state, actions] = defineState({ id: "" }, { pick: (st, _id: unknown) => st });
    const pick = actions.pick as ActionRef<[unknown]>;
    for (const bad of ["x", 1, null, undefined, true, [], [state.bind.id]]) {
      assert.throws(() => pick.with(bad as never), /バインディングか、フィールドごとの値のオブジェクトを渡します/, typeof bad);
    }
    assert.throws(() => pick.with({ f: undefined } as never), /with の f に書けるのは/);
    assert.throws(() => pick.with({ f: {} } as never), /with の f に書けるのは/);
    assert.throws(() => pick.with({ f: [1] } as never), /with の f に書けるのは/);
    assert.throws(() => pick.with({ f: () => {} } as never), /with の f に書けるのは/);
    assert.throws(() => pick.with({ f: 1n } as never), /with の f に書けるのは/);
    assert.throws(() => pick.with({ f: Symbol("s") } as never), /with の f に書けるのは/);
    // 境界:空のオブジェクト、null / 数値 / 真偽値 / 文字列の定数は通る
    assert.doesNotThrow(() => pick.with({} as never));
    assert.doesNotThrow(() => pick.with({ a: null, b: 0, c: false, d: "", e: state.bind.id } as never));
    return { view: p() };
  });
});

// ---- デファイナ ----

test("defineState の誤用:アクションを渡さない、オブジェクトでないアクションは例外", () => {
  const bad = (run: () => void) => () => defOf((): Blueprint => { run(); return { view: p() }; });
  const loose = defineState as unknown as (...a: unknown[]) => unknown;
  assert.throws(bad(() => loose({ a: 1 })), /defineState には初期値とアクションを渡します/);
  assert.throws(bad(() => loose({ a: 1 }, null)), /defineState には初期値とアクションを渡します/);
  assert.throws(bad(() => loose({ a: 1 }, "x")), /defineState には初期値とアクションを渡します/);
  assert.doesNotThrow(bad(() => defineState({ a: 1 }, {})));
});

test("defineState:初期値はクローンして持つ。後から元のオブジェクトを書き換えても、定義の初期値は変わらない", () => {
  const initial = { list: [1, 2], nested: { n: 1 } };
  const def = defOf((): Blueprint => { defineState(initial, {}); return { view: p() }; });
  initial.list.push(3);
  initial.nested.n = 9;
  assert.deepEqual(def.states[0]!.initial, { list: [1, 2], nested: { n: 1 } });
});

test("defineRef の誤用:タグ名か Island 以外は例外。名前は宣言順の番号で、Island は island タグ", () => {
  defOf((): Blueprint => {
    for (const bad of [undefined, null, 1, {}, () => {}, Slot]) assert.throws(() => (defineRef as unknown as (v: unknown) => unknown)(bad), /defineRef にはタグ名か Island を渡します/);
    const a = defineRef("input");
    const b = defineRef(Island);
    assert.equal(a.name, "0");
    assert.equal(b.name, "1");
    assert.equal(a.tag, "input");
    assert.equal(b.tag, "island");
    return { view: html(jsx("div", { children: [jsx("input", { ref: a }), jsx(Island, { ref: b })] })) };
  });
});

test("defineEach / defineDerived のソース:状態・props・ストアは通り、派生・一覧・ref・アクション・タスク・ただの値は例外", () => {
  const store = createStore({ initial: { items: [] as { id: string }[] }, actions: {} });
  defOf((props: PropsHandle<{ items: { id: string }[] }>): Blueprint => {
    const [state, actions] = defineState({ items: [] as { id: string }[] }, { noop: st => st });
    const s = defineStore(store);
    const key = (i: { id: string }) => i.id;
    // 通る元
    defineEach(state, st => st.items, key);
    defineEach(props, (pr: any) => pr.items, key);
    defineEach(s, st => st.items, key);
    const d = defineDerived(state, st => ({ n: st.items.length }));
    defineDerived(props, () => ({ m: 1 }));
    defineDerived(s, st => ({ k: st.items.length }));

    const each = defineEach(state, st => st.items, key);
    const task = defineTask(async () => {});
    const ref = defineRef("div");
    for (const [name, handle] of [["actions", actions], ["derive", d], ["each", each], ["task", task], ["ref", ref]] as const) {
      assert.throws(() => defineEach(handle as never, () => [], key), new RegExp(`defineEach に ${name} のハンドルは渡せません`));
      assert.throws(() => defineDerived(handle as never, () => ({})), new RegExp(`defineDerived に ${name} のハンドルは渡せません`));
    }
    for (const bad of [undefined, null, {}, [], 1, "state", { kind: "state" }]) {
      assert.throws(() => defineEach(bad as never, () => [], key), /defineEach には状態か props のハンドルを渡します/);
      assert.throws(() => defineDerived(bad as never, () => ({})), /defineDerived には状態か props のハンドルを渡します/);
    }
    return { view: p() };
  });
});

test("defineEach / defineDerived:ほかのスタンザのハンドルは例外", () => {
  let other!: unknown;
  defOf((): Blueprint => { [other] = defineState({ a: 1 }, {}); return { view: p() }; });
  assert.throws(() => defOf((): Blueprint => { defineEach(other as never, () => [], () => ""); return { view: p() }; }), /別のスタンザ\(.+\)のハンドルです/);
  assert.throws(() => defOf((): Blueprint => { defineDerived(other as never, () => ({})); return { view: p() }; }), /別のスタンザ\(.+\)のハンドルです/);
});

test("defineEach / defineDerived のバインディング:番号は宣言順で、一覧の行は項目全体 r番号、フィールド r番号.フィールド、派生は d番号.フィールド", () => {
  defOf((): Blueprint => {
    const [state] = defineState({ items: [] as { id: string; meta: { n: number } }[] }, {});
    const rows0 = defineEach(state, st => st.items, i => i.id);
    const rows1 = defineEach(state, st => st.items, i => i.id);
    const d0 = defineDerived(state, st => ({ a: st.items.length }));
    const d1 = defineDerived(state, st => ({ b: 1 }));
    assert.equal(d0.bind.a.path, "d0.a");
    assert.equal(d1.bind.b.path, "d1.b");
    const seen: string[] = [];
    const node0 = rows0.map(row => { seen.push(row.value.path, row.bind.id.path, row.bind.meta.bind.n.path); return jsx("li", {}); });
    rows1.map(row => { seen.push(row.value.path); return jsx("li", {}); });
    assert.deepEqual(seen, ["r0", "r0.id", "r0.meta.n", "r1"]);
    assert.equal((node0 as unknown as { kind: string }).kind, "each");
    return { view: p() };
  });
});

test("defineName の誤用:英数字とハイフンの名前以外は例外。同じ名前を何度頼んでも、スタンザをまたいでも衝突しない", () => {
  const names: string[] = [];
  const make = () => defOf((): Blueprint => {
    for (const bad of ["", "1a", "a b", "a-", "-a", "a--b", "a.b", "日本", undefined, 1, null]) {
      assert.throws(() => defineName(bad as never), /defineName には英数字とハイフンの名前を渡します/, String(bad));
    }
    for (const ok of ["spin", "a1", "a-b", "a-b-c", "A"]) names.push(defineName(ok));
    names.push(defineName("spin"));
    return { view: p() };
  });
  const first = make();
  const second = make();
  assert.match(names[0]!, /^spin-\d+$/);
  assert.equal(new Set(names).size, names.length);
  assert.equal(first.names.length, 6);
  assert.deepEqual(first.names.filter(n => second.names.includes(n)), []);
});

test("defineTask の誤用:関数でない、done / fail が自分のアクションでない・引数付きなら例外", () => {
  let foreign!: ActionRef<[]>;
  defOf((): Blueprint => { const [, a] = defineState({}, { go: st => st }); foreign = a.go as never; return { view: p() }; });
  defOf((props: PropsHandle<{ cb: (r: string) => void }>): Blueprint => {
    const [state, actions] = defineState({ s: "" }, { done: (st, _r: string) => st, fail: (st, _m: string) => st, plain: st => st });
    for (const bad of [undefined, null, "fn", {}]) assert.throws(() => (defineTask as unknown as (v: unknown) => unknown)(bad), /defineTask には非同期の関数を渡します/);
    assert.throws(() => defineTask(async () => "", { done: foreign as never }), /defineTask の done には自分のアクション/);
    assert.throws(() => defineTask(async () => "", { fail: foreign as never }), /defineTask の fail には自分のアクション/);
    assert.throws(() => defineTask(async () => "", { done: actions.done.with(state.bind.s) as never }), /done には自分のアクション.*\.with なし/);
    assert.throws(() => defineTask(async () => "", { done: "done" as never }), /defineTask の done/);
    // 通る形
    const t = defineTask(async () => "", { mode: "queue", done: actions.done, fail: props.cb });
    assert.equal(t.run.target, "$task0");
    return { view: p() };
  });
});

test("defineTask:既定の mode は replace。done / fail は ActionRef(自分は 番号.名前、props は @名前)で持つ", () => {
  const def = defOf((props: PropsHandle<{ cb: (m: string) => void }>): Blueprint => {
    const [, actions] = defineState({}, { done: (st, _r: string) => st });
    defineTask(async () => "");
    defineTask(async () => "", { mode: "drop", done: actions.done as never, fail: props.cb });
    return { view: p() };
  });
  assert.equal(def.tasks[0]!.mode, "replace");
  assert.equal(def.tasks[0]!.done, undefined);
  assert.equal(def.tasks[1]!.mode, "drop");
  assert.equal(def.tasks[1]!.done, "0.done");
  assert.equal(def.tasks[1]!.fail, "@cb");
  // 状態は defineState の 1 つと defineTask ごとに 1 つ増え、アクションは $task番号 で区別する
  assert.equal(def.states.length, 3);
});

test("defineStore:ストア以外は例外、同じストアを 2 回は例外、番号は宣言順でバインディングとアクションに現れる", () => {
  const a = createStore({ initial: { x: 0 }, actions: { go: state => state } });
  const b = createStore({ initial: { y: 0 }, actions: { stop: state => state } });
  defOf((): Blueprint => {
    for (const bad of [undefined, null, "sa", { name: "sa" }, { ...a }]) assert.throws(() => defineStore(bad as never), /defineStore には createStore\(…\) で作ったストアを渡します/);
    const sa = defineStore(a);
    const sb = defineStore(b);
    assert.equal(sa.bind.x.path, "s0.x");
    assert.equal(sb.bind.y.path, "s1.y");
    assert.equal(sb.actions.stop.target, "^1.stop");
    assert.throws(() => defineStore(a), /同じストアを 2 回 defineStore しています/);
    assert.equal(sa.kind, "store");
    return { view: p() };
  });
  // 別のスタンザなら、同じストアを使える
  assert.deepEqual(defOf((): Blueprint => { defineStore(a); return { view: p() }; }).stores, [a]);
});

test("スタンザの外でデファイナを呼ぶ(モジュールの最上位、return の後)と例外。デファイナごとに呼んだ名前を通知する", () => {
  let later!: () => void;
  const def = defOf((): Blueprint => { later = () => defineState({}, {}); return { view: p() }; });
  const store = createStore({ initial: {}, actions: {} });
  const calls: [string, () => unknown][] = [
    ["defineState", () => defineState({}, {})],
    ["defineRef", () => defineRef("div")],
    ["defineEach", () => defineEach(undefined as never, () => [], () => "")],
    ["defineDerived", () => defineDerived(undefined as never, () => ({}))],
    ["defineName", () => defineName("x")],
    ["defineTask", () => defineTask(async () => {})],
    ["defineStore", () => defineStore(store)],
  ];
  for (const [name, call] of calls) {
    assert.throws(call, new RegExp(`${name} はスタンザの中で、同期的に呼びます`), name);
  }
  // スタンザの中で作った関数を、return の後に呼んでも同じ
  assert.throws(later, /defineState はスタンザの中で、同期的に呼びます/);
  // 拒否されても、定義は増えない
  assert.equal(def.states.length, 0);
  assert.equal(def.stores.length, 0);
});

test("スタンザの中で別のスタンザが実行されても、ハンドルはそれぞれのスタンザに定義される", () => {
  const Inner = (): Blueprint => { defineState({ inner: 1 }, {}); return { view: p() }; };
  const outer = defOf((): Blueprint => {
    defineState({ a: 1 }, {});
    const inner = defOf(Inner);   // ここで Inner のスタンザが実行される
    defineState({ b: 2 }, {});
    assert.deepEqual(inner.states.map(s => s.initial), [{ inner: 1 }]);
    return { view: p() };
  });
  assert.deepEqual(outer.states.map(s => s.initial), [{ a: 1 }, { b: 2 }]);
});

test("入れ子の定義の中で作った関数を、外側の定義が動いている間に呼ぶと、外側の定義に宣言される(所有者は呼び出しの文脈で決まる)", () => {
  let late!: () => void;
  const Inner = (): Blueprint => { late = () => { defineState({ late: 1 }, {}); }; return { view: p() }; };
  const outer = defOf((): Blueprint => {
    const inner = defOf(Inner);
    late();
    assert.equal(inner.states.length, 0);
    return { view: p() };
  });
  assert.deepEqual(outer.states.map(s => s.initial), [{ late: 1 }]);
});

test("props を分割代入で受け取っても needs になり、関数は ActionRef になる", () => {
  const def = defOf(({ bind, go }: PropsHandle<{ title: string; go: () => void }>): Blueprint => {
    assert.equal(bind.title.path, "n.title");
    assert.ok(go instanceof ActionRef);
    return { view: p() };
  });
  assert.equal(def.needs, true);
});

test("スタンザが投げても、次のスタンザのハンドルは正しい所有者に定義される", () => {
  assert.throws(() => defOf((): Blueprint => { defineState({}, {}); throw new Error("boom"); }), /boom/);
  assert.throws(() => defineState({}, {}), /スタンザの中で/);
  const ok = defOf((): Blueprint => { defineState({ n: 1 }, {}); return { view: p() }; });
  assert.equal(ok.states.length, 1);
});

// ---- props ----

test("props を引数に取るスタンザだけが needs になる。props の値はバインディング、関数は ActionRef", () => {
  assert.equal(defOf((): Blueprint => ({ view: p() })).needs, false);
  assert.equal(defOf((_props: PropsHandle<{}>): Blueprint => ({ view: p() })).needs, true);
  defOf((props: PropsHandle<{ title: string; go: () => void }>): Blueprint => {
    assert.equal((props as { kind: string }).kind, "needs");
    assert.equal(props.bind.title.path, "n.title");
    assert.equal(Reflect.get(props.bind, Symbol.iterator), undefined);
    assert.ok(props.go instanceof ActionRef);
    return { view: p() };
  });
});

// ---- スタンザの返り値 ----

test("スタンザの返り値の誤用:オブジェクトでない、connect が関数でない、view が文字列は例外", () => {
  for (const bad of [undefined, null, "view", 1]) assert.throws(() => defOf((): Blueprint => bad as never), /スタンザは \{ view, style, connect \} を返します/, String(bad));
  assert.throws(() => defOf((): Blueprint => undefined as never), /スタンザは.*を返します/);
  assert.throws(() => defOf((): Blueprint => ({ view: p(), connect: "x" }) as never), /connect には関数を渡します/);
  assert.throws(() => defOf((): Blueprint => ({ view: "text" }) as never), /view にはマークアップを渡します/);
  assert.throws(() => defOf((): Blueprint => ({ view: html(jsx("div", {})), other: 1 }) as never), /定義に other は書けません.*view、style、connect/);
});

test("スタンザが返す値は、定義から style と connect を受け取る", () => {
  const connect = () => {};
  const def = defOf((): Blueprint => ({ view: p(), style: "p { }" as never, connect }));
  assert.deepEqual(def.css, ["p { }"]);
  assert.deepEqual(def.connects, [connect]);
  const none = defOf((): Blueprint => ({ view: p() }));
  assert.deepEqual(none.css, []);
  assert.deepEqual(none.connects, []);
});

// ---- 遅延評価 ----

test("スタンザは、初めて使うまで呼ばれず、何度使っても 1 回だけ呼ばれる", () => {
  let runs = 0;
  const S = (): Blueprint => { runs++; return { view: p() }; };
  assert.equal(runs, 0);
  // 取り出すだけ(run = false)では動かさない
  const raw = defOf(S, false);
  assert.equal(runs, 0);
  assert.equal(raw.tree, undefined);
  const def = defOf(S);
  assert.equal(runs, 1);
  assert.equal(def, raw);
  assert.ok(def.tree);
  defOf(S); defOf(S, false); defOf(S);
  assert.equal(runs, 1);
});

test("collectDefs は、辿り着いたスタンザを実行する(配置されなかったスタンザは動かさない)", () => {
  const runs: string[] = [];
  const Leaf = (): Blueprint => { runs.push("leaf"); return { view: p() }; };
  const Unused = (): Blueprint => { runs.push("unused"); return { view: p() }; };
  const Mid = (): Blueprint => { runs.push("mid"); return { view: html(jsx("div", { children: jsx(Leaf, {}) })) }; };
  const App = (): Blueprint => { runs.push("app"); return { view: doc(jsx(Mid, {})) as never }; };
  void Unused;
  assert.deepEqual(runs, []);
  collectDefs(defOf(App, false));
  assert.deepEqual(runs, ["app", "mid", "leaf"]);
  collectDefs(defOf(App));
  assert.deepEqual(runs, ["app", "mid", "leaf"]);
});

test("スタンザが自分自身を配置しても、再び実行されない", () => {
  let runs = 0;
  const Tree = (): Blueprint => { runs++; return { view: html(jsx("ul", { children: jsx(Tree, {}) })) }; };
  const ids = collectDefs(defOf(Tree));
  assert.equal(runs, 1);
  assert.deepEqual([...ids.keys()], ["0"]);
  assert.equal(ids.get("0"), defOf(Tree));
});

test("スタンザが例外を投げたら、2 回目に使っても同じ例外になる", () => {
  const Bad = (): Blueprint => { throw new Error("壊れた定義"); };
  assert.throws(() => defOf(Bad), /壊れた定義/);
  assert.throws(() => defOf(Bad), /壊れた定義/);
});

test("defOf:スタンザ以外は例外", () => {
  for (const bad of [undefined, null, {}, "stanza", 1]) assert.throws(() => defOf(bad), /スタンザを渡します/);
  assert.throws(() => defOf(() => {}), /スタンザは.*を返します/);
});

test("Slot / Island は JSX に書く", () => {
  assert.throws(() => (Slot as unknown as (p: unknown) => unknown)({}), /Slot は view の中に/);
  assert.throws(() => (Island as unknown as (p: unknown) => unknown)({}), /Island は view の中に/);
});

// ---- collectDefs ----

test("collectDefs:ID は 0 から木を辿る順(深さ優先)で、呼び直しても同じ。初めに配置するのが 0", () => {
  const build = () => {
    const D = (): Blueprint => {
      return { view: p() };
    };
    const C = (): Blueprint => {
      return { view: p() };
    };
    const B = (): Blueprint => {
      return { view: html(jsx("div", { children: jsx(D, {}) })) };
    };
    const A = (): Blueprint => {
      return { view: html(jsx("div", { children: [jsx(B, {}), jsx(C, {})] })) };
    };
    const App = (): Blueprint => {
      return { view: doc(jsx(A, {}), jsx(D, {})) as never };
    };
    return { App, A, B, C, D };
  };
  const { App, A, B, C, D } = build();
  const ids = collectDefs(defOf(App));
  assert.deepEqual([...ids.entries()].map(([id, d]) => [id, d]), [["0", defOf(App)], ["1", defOf(A)], ["2", defOf(B)], ["3", defOf(D)], ["4", defOf(C)]]);
  for (const [id, d] of ids) assert.equal(d.id, id);
  // 同じ木を作り直しても、同じ順序
  const again = build();
  const ids2 = collectDefs(defOf(again.App));
  assert.deepEqual([...ids2.values()].map(d => d.id), ["0", "1", "2", "3", "4"]);
  assert.equal(defOf(again.C).id, "4");
});

test("collectDefs:ルート要素の直下・一覧の行・条件・スロットの子に配置したスタンザも辿る", () => {
  const InRow = (): Blueprint => {
    return { view: p() };
  };
  const InWhen = (): Blueprint => {
    return { view: p() };
  };
  const InRoot = (): Blueprint => {
    return { view: p() };
  };
  const InSlot = (): Blueprint => {
    return { view: p() };
  };
  const Inside = (): Blueprint => {
    return { view: p() };
  };
  const Panel = (): Blueprint => {
    return { view: html(jsx("section", { children: [jsx(Inside, {}), jsx(Slot, {})] })) };
  };
  const App = (): Blueprint => {
    const [state] = defineState({ items: [] as { id: string }[], on: true }, {});
    const rows = defineEach(state, st => st.items, i => i.id);
    return { view: html(jsx("div", { children: [
      jsx(InRoot, {}),
      jsx("ul", { children: rows.map(() => jsx("li", { children: jsx(InRow, {}) })) }),
      jsx("div", { present: state.bind.on, children: jsx(InWhen, {}) }),
      jsx(Panel, { children: jsx(InSlot, {}) }),
    ] })) };
  };
  const ids = collectDefs(defOf(App));
  const order = [...ids.values()];
  assert.deepEqual(order, [defOf(App), defOf(InRoot), defOf(InRow), defOf(InWhen), defOf(Panel), defOf(Inside), defOf(InSlot)]);
});

test("collectDefs:相互に配置し合うスタンザでも、無限に辿らず 1 つずつ数える", () => {
  const A = (): Blueprint => {
    return { view: html(jsx("div", { children: jsx(B, {}) })) };
  };
  const B = (): Blueprint => {
    return { view: html(jsx("div", { children: [jsx(A, {}), jsx(B, {})] })) };
  };
  const ids = collectDefs(defOf(A));
  assert.deepEqual([...ids.values()], [defOf(A), defOf(B)]);
});

test("collectDefs:渡した ID の表に続けて振り、既にある定義は振り直さない。新しい表なら振り直す", () => {
  const Shared = (): Blueprint => {
    return { view: p() };
  };
  const Other = (): Blueprint => {
    return { view: html(jsx("div", { children: jsx(Shared, {}) })) };
  };
  const First = (): Blueprint => {
    return { view: doc(jsx(Shared, {})) as never };
  };
  const Second = (): Blueprint => {
    return { view: doc(jsx(Other, {})) as never };
  };
  const ids = collectDefs(defOf(First));
  assert.equal(defOf(Shared).id, "1");
  collectDefs(defOf(Other), ids);
  assert.equal(defOf(Shared).id, "1");
  assert.equal(defOf(Other).id, "2");
  assert.deepEqual([...ids.keys()], ["0", "1", "2"]);
  // 同じ表に、同じ定義をもう一度渡しても増えない
  collectDefs(defOf(Other), ids);
  assert.equal(ids.size, 3);
  // 別のページ(新しい表)では、そのページの順に振り直す
  const ids2 = collectDefs(defOf(Second));
  assert.deepEqual([...ids2.values()], [defOf(Second), defOf(Other), defOf(Shared)]);
  assert.equal(defOf(Shared).id, "2");
  assert.equal(defOf(Other).id, "1");
});

test("createStore は初期値をクローンし、インスタンスごとに別の状態を持つ", () => {
  const initial = { n: 1 };
  const options = { initial, actions: { add: (state: typeof initial, n: number) => ({ n: state.n + n }) } };
  const a = createStore(options);
  const b = createStore(options);
  initial.n = 10;
  a.actions.add(2);
  assert.deepEqual(a.get(), { n: 3 });
  assert.deepEqual(b.get(), { n: 1 });
});

test("createStore は不正な初期値やアクションを拒否する", () => {
  for (const input of [undefined, null, "old-name"]) {
    assert.throws(() => createStore(input as never), /initial, actions/);
  }
  assert.throws(() => createStore({ initial: 1 as never, actions: {} }), /initial/);
  assert.throws(() => createStore({ initial: {}, actions: { bad: 1 } as never }), /actions/);
});

// ---- defineState の初期値の誤用 ----

test("defineState の初期値:関数を含む値はクローンできず、定義時に例外になる", () => {
  assert.throws(() => defOf((): Blueprint => {
    defineState({ cb: () => {} }, {});
    return { view: p() };
  }));
});

test("defineState の初期値:オブジェクトでない値(null・数)は、定義時に分かる例外にする", () => {
  for (const bad of [null, 1, "s"]) {
    assert.throws(() => defOf((): Blueprint => {
      (defineState as unknown as (i: unknown, a: object) => unknown)(bad, {});
      return { view: p() };
    }), /defineState には/, String(bad));
  }
});

test("defineTask の bind:Object.prototype の名前(constructor など)はないフィールドとして例外にする", () => {
  defOf((): Blueprint => {
    const task = defineTask(async () => {});
    assert.throws(() => Reflect.get(task.bind, "constructor"), /タスクの状態に constructor はありません/);
    assert.ok(task.bind.pending);
    return { view: p() };
  });
});

test("collectDefs:スタンザが投げた定義には ID を振らず、登録しない", () => {
  const Bad = (): Blueprint => { throw new Error("壊れた定義"); };
  const ids = new Map<string, Def>();
  assert.throws(() => collectDefs(defOf(Bad, false), ids), /壊れた定義/);
  assert.equal(ids.size, 0);
  assert.throws(() => collectDefs(defOf(Bad, false), ids), /壊れた定義/);
});

test("Binding.map / when と parsePath / applyTransform:変換番号の往復と誤用検査", () => {
  let late!: Binding<number>;
  let mapped!: Binding<number>;
  let chained!: Binding<string>;
  let flagEmpty!: Binding<string | null>;
  let flagTrue!: Binding<string | null>;
  let flagPair!: Binding<string>;
  let kindMatch!: Binding<string>;
  let postIs!: Binding<boolean>;
  let postNot!: Binding<boolean>;
  const def = defOf((): Blueprint => {
    const [state] = defineState({ ratio: 0.5, active: true, kind: "a|b" }, {});
    late = state.bind.ratio;
    mapped = state.bind.ratio.map(r => Math.round(r * 100));
    chained = mapped.map(n => `${n}%`);
    flagEmpty = state.bind.active.when("");
    flagTrue = state.bind.active.when("true", null);
    flagPair = state.bind.active.when("開く", "閉じる");
    kindMatch = state.bind.kind.is("a|b").when("一致", "不一致");
    postIs = mapped.is(50);
    postNot = postIs.not();

    assert.throws(() => mapped.map("bad" as never), /値を変換する関数/);
    assert.throws(() => (mapped as unknown as { bind: unknown }).bind, /変換したバインディング/);
    assert.throws(() => mapped.present(() => jsx("div", {})), /変換していないバインディング/);
    assert.throws(() => mapped.is(state.bind.ratio), /別のバインディングを渡せません/);
    assert.throws(() => state.bind.ratio.is(mapped), /変換したバインディング/);
    return { view: p() };
  });

  assert.match(mapped.path, /^0\.ratio\|0$/);
  assert.deepEqual(parsePath(mapped.path), { source: "0", key: "ratio", test: undefined, transform: 0 });
  assert.equal(applyTransform(def, parsePath(mapped.path), 0.5), 50);
  assert.equal(applyTransform(def, parsePath(chained.path), 0.5), "50%");
  assert.equal(applyTransform(def, parsePath(flagEmpty.path), true), "");
  assert.equal(applyTransform(def, parsePath(flagEmpty.path), false), null);
  assert.equal(applyTransform(def, parsePath(flagTrue.path), true), "true");
  assert.equal(applyTransform(def, parsePath(flagTrue.path), false), null);
  assert.equal(applyTransform(def, parsePath(flagPair.path), true), "開く");
  assert.equal(applyTransform(def, parsePath(flagPair.path), false), "閉じる");
  const parsedKind = parsePath(kindMatch.path);
  assert.equal(parsedKind.test?.eq, "a|b");
  assert.equal(applyTransform(def, parsedKind, applyTest(parsedKind, "a|b")), "一致");
  assert.equal(applyTransform(def, parsePath(postIs.path), 0.5), true);
  assert.equal(applyTransform(def, parsePath(postNot.path), 0.5), false);
  assert.deepEqual(parsePath("0.a|b"), { source: "0", key: "a|b", test: undefined });
  assert.throws(() => late.map(n => n), /スタンザの中で同期的に呼びます/);
});

test("defineContext:target は ~番号.名前 になり、スタンザ外や不正な契約は例外", () => {
  const ctx = createContext<{ open(id: string): void; close(): void }>("library");
  const def = defOf((): Blueprint => {
    const lib = defineContext(ctx);
    assert.equal(lib.close.target, "~0.close");
    assert.equal(lib.open.target, "~0.open");
    assert.throws(() => defineContext({} as never), /createContext/);
    return { view: p() };
  });
  assert.equal(def.contexts[0], ctx);
  assert.throws(() => defineContext(ctx), /スタンザの中で/);
});
