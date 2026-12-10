// 対象:src/runtime/command.ts(送信は start.ts の $cmd 操作、受信は connect.ts の use(command).handle から)
// 命令(createCommand / defineCommand)の振る舞い:送る・受ける・宛先は受ける側が決める・外れる・例外の境界。

import { click, host, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCommand, defineCommand, defineEach, defineState, html, type StanzaDefinition, type Props } from "../index.ts";
import { collectErrors, mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import { defOf } from "../define.ts";

const bold = createCommand("bold");
const jump = createCommand<{ line: number }>("jump");

/** 命令を受けるスタンザ。active が真のときだけ実行する(宛先は受ける側が決める) */
function receiver(log: string[], name: string, active: () => boolean) {
  return (): StanzaDefinition => {
    const b = defineCommand(bold);
    const j = defineCommand(jump);
    return {
      view: html(jsx("i", {})),
      connect: ({ use, signal }) => {
        use(b).handle(() => { if (active()) log.push(`${name}:bold`); }, { signal });
        use(j).handle(({ line }) => { if (active()) log.push(`${name}:jump ${line}`); }, { signal });
      },
    };
  };
}

test("マークアップの send で送ると、受けているスタンザの関数がその場で呼ばれ、宛先は受ける側が決める", () => {
  const log: string[] = [];
  let active = "a";
  const Bar = (): StanzaDefinition => {
    const b = defineCommand(bold);
    return { view: html(jsx("button", { onClick: b.send, children: "B" })) };
  };
  const bar = track(mount(Bar, host()));
  track(mount(receiver(log, "a", () => active === "a"), host()));
  track(mount(receiver(log, "b", () => active === "b"), host()));
  click(bar.element);
  active = "b";
  click(bar.element);
  assert.deepEqual(log, ["a:bold", "b:bold"]);
});

test("引数は .with で渡す(束縛から、イベントのときの値を引く)", () => {
  const log: string[] = [];
  const Outline = (): StanzaDefinition => {
    const [st] = defineState({ items: [{ id: "x", line: 3 }, { id: "y", line: 7 }] }, {});
    const rows = defineEach(st, s => s.items, i => i.id);
    const j = defineCommand(jump);
    return { view: html(jsx("ul", { children: rows.map(row => jsx("li", { onClick: j.send.with({ line: row.bind.line }), children: row.bind.id })) })) };
  };
  const outline = track(mount(Outline, host()));
  track(mount(receiver(log, "e", () => true), host()));
  const items = outline.element.querySelectorAll("li");
  click(items[1]!);
  click(items[0]!);
  assert.deepEqual(log, ["e:jump 7", "e:jump 3"]);
});

test("connect の use(command).send でも送れる。受け手がなければ何もしない", () => {
  const log: string[] = [];
  const control = { send() {} };
  const Sender = (): StanzaDefinition => {
    const j = defineCommand(jump);
    return { view: html(jsx("i", {})), connect: ({ use }) => { control.send = () => use(j).send({ line: 1 }); } };
  };
  track(mount(Sender, host()));
  assert.doesNotThrow(() => control.send());
  track(mount(receiver(log, "r", () => true), host()));
  control.send();
  assert.deepEqual(log, ["r:jump 1"]);
});

test("send は props で子に渡せる", () => {
  const log: string[] = [];
  const Button = (props: Props<{ go: () => void }>): StanzaDefinition => {
    return { view: html(jsx("button", { onClick: props.go })) };
  };
  const Bar = (): StanzaDefinition => {
    const b = defineCommand(bold);
    return { view: html(jsx("div", { children: jsx(Button, { go: b.send }) })) };
  };
  const bar = track(mount(Bar, host()));
  track(mount(receiver(log, "c", () => true), host()));
  click(bar.element.querySelector("button")!);
  assert.deepEqual(log, ["c:bold"]);
});

test("受けたスタンザが止まると、受けなくなる(connect の signal で外れる)。状態には何も残らない", () => {
  const log: string[] = [];
  const control = { send() {} };
  const Sender = (): StanzaDefinition => {
    const b = defineCommand(bold);
    return { view: html(jsx("i", {})), connect: ({ use }) => { control.send = () => use(b).send(); } };
  };
  track(mount(Sender, host()));
  const r = mount(receiver(log, "gone", () => true), host());
  control.send();
  r.stop();
  control.send();
  assert.deepEqual(log, ["gone:bold"]);
  // 送る側の定義に状態の欄は増えない
  assert.equal(defOf(Sender).states.length, 0);
});

test("送っている途中で外れた受け手は呼ばない。handle の戻り値でも外せる。止まった送り手の send は何もしない", () => {
  const log: string[] = [];
  const control = { send() {}, off() {}, abortB() {} };
  const Sender = (): StanzaDefinition => {
    const b = defineCommand(bold);
    return { view: html(jsx("i", {})), connect: ({ use }) => { control.send = () => use(b).send(); } };
  };
  const Pair = (): StanzaDefinition => {
    const b = defineCommand(bold);
    return {
      view: html(jsx("i", {})),
      connect: ({ use, signal }) => {
        const inner = new AbortController();
        use(b).handle(() => { log.push("a"); control.abortB(); }, { signal });
        use(b).handle(() => log.push("b"), { signal: AbortSignal.any([signal, inner.signal]) });
        control.abortB = () => inner.abort();
      },
    };
  };
  const sender = mount(Sender, host());
  track(mount(Pair, host()));
  control.send();                 // a が b を外すので、b は呼ばれない
  assert.deepEqual(log, ["a"]);

  log.length = 0;
  const Off = (): StanzaDefinition => {
    const b = defineCommand(bold);
    return { view: html(jsx("i", {})), connect: ({ use, signal }) => { control.off = use(b).handle(() => log.push("off"), { signal }); } };
  };
  track(mount(Off, host()));
  control.off();
  control.send();
  assert.deepEqual(log, ["a"]);

  log.length = 0;
  const stale = control.send;
  sender.stop();
  stale();
  assert.deepEqual(log, []);
});

test("受け手が投げても残りの受け手は呼ばれ、例外は受けたスタンザのものとして onError に送る(送った側には投げない)", () => {
  const log: string[] = [];
  const control = { send() {} };
  const Sender = (): StanzaDefinition => {
    const b = defineCommand(bold);
    return { view: html(jsx("i", {})), connect: ({ use }) => { control.send = () => use(b).send(); } };
  };
  const Boom = (): StanzaDefinition => {
    const b = defineCommand(bold);
    return { view: html(jsx("i", {})), connect: ({ use, signal }) => { use(b).handle(() => { throw new Error("boom"); }, { signal }); } };
  };
  const errors = collectErrors();
  track(mount(Sender, host()));
  const boom = track(mount(Boom, host()));
  track(mount(receiver(log, "ok", () => true), host()));
  assert.doesNotThrow(() => control.send());
  assert.deepEqual(log, ["ok:bold"]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]!.info.phase, "command");
  assert.equal(errors[0]!.info.stanza, boom.element.getAttribute("data-stanza"));
});

test("誤用:handle に signal がない・関数でない、契約でないものや同じ命令を 2 回 defineCommand、名前が英数字でない", () => {
  const Bad = (run: (h: { handle(fn: unknown, o?: unknown): unknown }) => void) => (): StanzaDefinition => {
    const b = defineCommand(bold);
    return { view: html(jsx("i", {})), connect: ({ use }) => run(use(b) as never) };
  };
  assert.throws(() => mount(Bad(h => h.handle(() => {})), host()), /connect の signal を渡します/);
  assert.throws(() => mount(Bad(h => h.handle("x", { signal: new AbortController().signal })), host()), /handle には関数を渡します/);
  assert.throws(() => defOf((): StanzaDefinition => { defineCommand({} as never); return { view: html(jsx("i", {})) }; }), /createCommand/);
  assert.throws(() => defOf((): StanzaDefinition => { defineCommand(bold); defineCommand(bold); return { view: html(jsx("i", {})) }; }), /2 回 defineCommand/);
  assert.throws(() => createCommand("1x"), /命令の名前は英数字/);
  assert.throws(() => defineCommand(bold), /defineCommand は定義関数の中で/);
});
