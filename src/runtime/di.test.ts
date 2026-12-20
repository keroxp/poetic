// 対象:src/runtime/di.ts。静的な依存注入 createContext / defineContext。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkView } from "../check.ts";
import {
  createContext, createRoot, defineContext, defineEach, defineHandler, defineState, defineTask, html,
  type Props, type StanzaDefinition,
} from "../index.ts";
import { jsx } from "../jsx-runtime.ts";
import { mount } from "../testing/mount.ts";

test("createRoot({ context }) は兄弟の root.mount 同士で静的な依存を共有できる", () => {
  const log: string[] = [];
  const actionsCtx = createContext<{ open(id: string): void; prefix: string }>("actions");
  const A = (): StanzaDefinition => {
    const actions = defineContext(actionsCtx);
    const run = defineHandler(({ use }) => use(actions).open(`${use(actions).prefix}-a`));
    return { view: html(jsx("button", { id: "a", onclick: run, children: "a" })) };
  };
  const B = (): StanzaDefinition => {
    const actions = defineContext(actionsCtx);
    const run = defineHandler(({ use }) => use(actions).open(`${use(actions).prefix}-b`));
    return { view: html(jsx("button", { id: "b", onclick: run, children: "b" })) };
  };
  const root = track(createRoot({
    context: [actionsCtx.provide({ prefix: "root", open: id => log.push(id) })],
  }));
  const p1 = host();
  const p2 = host();
  root.mount(A, p1);
  root.mount(B, p2);
  click(p1.querySelector("#a")!);
  click(p2.querySelector("#b")!);
  assert.deepEqual(log, ["root-a", "root-b"]);
});

test("defineContext は深い子孫(present / defineEach / 入れ子スタンザ)まで props リレーなしで届く", () => {
  const calls: string[] = [];
  interface LibraryApi {
    open(id: string): void;
    newNote(): void;
  }
  const libraryCtx = createContext<LibraryApi>("library");

  const NoteRow = (props: Props<{ id: string }>): StanzaDefinition => {
    const lib = defineContext(libraryCtx);
    return {
      view: html(jsx("button", { class: "note", onclick: lib.open.with(props.bind.id), children: props.bind.id })),
    };
  };
  const Group = (props: Props<{ items: readonly { id: string }[] }>): StanzaDefinition => {
    const rows = defineEach(props, p => p.items, i => i.id);
    return {
      view: html(jsx("div", { children: rows.map(row => jsx(NoteRow, { id: row.bind.id })) })),
    };
  };
  const Shell = (): StanzaDefinition => {
    const lib = defineContext(libraryCtx);
    const [state, actions] = defineState(
      { shown: true, items: [{ id: "n1" }, { id: "n2" }] },
      { toggle: st => ({ ...st, shown: !st.shown }) },
    );
    return {
      view: html(jsx("section", { children: [
        jsx("button", { class: "new", onclick: lib.newNote, children: "+" }),
        jsx("button", { class: "toggle", onclick: actions.toggle, children: "t" }),
        jsx(Group, { present: state.bind.shown, items: state.bind.items }),
      ] })),
    };
  };

  // DOM レスの checkView でも context 値なしで通る
  assert.doesNotThrow(() => checkView(Shell));

  const place = host();
  track(mount(Shell, place, {
    context: [libraryCtx.provide({ open: id => calls.push(`open:${id}`), newNote: () => calls.push("new") })],
  }));
  click(place.querySelector(".new")!);
  for (const button of place.querySelectorAll(".note")) click(button);
  click(place.querySelector(".toggle")!);
  click(place.querySelector(".toggle")!);
  click(place.querySelector(".note")!);
  assert.deepEqual(calls, ["new", "open:n1", "open:n2", "open:n1"]);
});

test("mount({ context }) はルートの提供値をそのマウントと子孫だけ上書きする", () => {
  const seen: string[] = [];
  const labelCtx = createContext<{ report(): void }>("label");
  const Leaf = (): StanzaDefinition => {
    const ctx = defineContext(labelCtx);
    return { view: html(jsx("button", { onclick: ctx.report, children: "go" })) };
  };
  const root = track(createRoot({
    context: [labelCtx.provide({ report: () => seen.push("root") })],
  }));
  const p1 = host();
  const p2 = host();
  root.mount(Leaf, p1);
  root.mount(Leaf, p2, { context: [labelCtx.provide({ report: () => seen.push("override") })] });
  click(p1.querySelector("button")!);
  click(p2.querySelector("button")!);
  assert.deepEqual(seen, ["root", "override"]);
});

test("context の関数を props で子に渡し、defineTask の done にも渡せる", async () => {
  const calls: string[] = [];
  const apiCtx = createContext<{ save(value: string): void; done(value: string): void }>("api");
  const Child = (props: Props<{ onSave(value: string): void }>): StanzaDefinition => {
    const [state] = defineState({ v: "hello" }, {});
    return { view: html(jsx("button", { id: "child", onclick: props.onSave.with(state.bind.v), children: "save" })) };
  };
  const Parent = (): StanzaDefinition => {
    const api = defineContext(apiCtx);
    const task = defineTask(async () => "ok", { done: api.done });
    return { view: html(jsx("div", { children: [
      jsx(Child, { onSave: api.save }),
      jsx("button", { id: "task", onclick: task.run, children: "run" }),
    ] })) };
  };
  const place = host();
  track(mount(Parent, place, {
    context: [apiCtx.provide({
      save: v => calls.push(`save:${v}`),
      done: v => calls.push(`done:${v}`),
    })],
  }));
  click(place.querySelector("#child")!);
  click(place.querySelector("#task")!);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(calls, ["save:hello", "done:ok"]);
});

test("context のメソッドは onclick から呼んでも this を保つ", () => {
  class Service {
    prefix = "svc";
    log: string[] = [];
    record(name: string) { this.log.push(`${this.prefix}:${name}`); }
  }
  const service = new Service();
  const svcCtx = createContext<Service>("service");
  const S = (): StanzaDefinition => {
    const svc = defineContext(svcCtx);
    const [state] = defineState({ name: "x" }, {});
    return { view: html(jsx("button", { onclick: svc.record.with(state.bind.name), children: "go" })) };
  };
  const place = host();
  track(mount(S, place, { context: [svcCtx.provide(service)] }));
  click(place.querySelector("button")!);
  assert.deepEqual(service.log, ["svc:x"]);
});

test("default 値を持つ context は提供なしでも解決し、undefined 提供も default より優先される", () => {
  const seen: unknown[] = [];
  const optCtx = createContext<string | undefined>("opt", { default: "fallback" });
  const S = (): StanzaDefinition => {
    const opt = defineContext(optCtx);
    return {
      view: html(jsx("div", {})),
      connect: ({ use }) => { seen.push(use(opt)); },
    };
  };
  const p1 = host();
  const p2 = host();
  track(mount(S, p1));
  track(mount(S, p2, { context: [optCtx.provide(undefined)] }));
  assert.deepEqual(seen, ["fallback", undefined]);
});

test("提供がない必須 context と同じ定義内での重複 defineContext は例外になる", () => {
  const missingCtx = createContext<{ run(): void }>("missing");
  const Needs = (): StanzaDefinition => {
    defineContext(missingCtx);
    return { view: html(jsx("div", {})) };
  };
  const place = host();
  assert.throws(() => mount(Needs, place), /コンテキスト missing が提供されていません/);
  assert.equal(place.children.length, 0);

  const Dup = (): StanzaDefinition => {
    defineContext(missingCtx);
    defineContext(missingCtx);
    return { view: html(jsx("div", {})) };
  };
  assert.throws(() => mount(Dup, host(), { context: [missingCtx.provide({ run() {} })] }), /2 回 defineContext/);

  assert.throws(() => createContext("1bad"), /英数字とハイフン/);
  assert.throws(() => createContext("ok", {} as never), /\{ default: 値 \}/);
});

test("createRoot の context の重複・不正な引数は例外になる", () => {
  const ctx = createContext<{ run(): void }>("dup");
  assert.throws(() => createRoot({ context: [ctx.provide({ run() {} }), ctx.provide({ run() {} })] }), /重複しています/);
  assert.throws(() => createRoot({ context: "bad" as never }), /配列を渡します/);
  assert.throws(() => createRoot({ context: [{} as never] }), /ctx\.provide/);
});
