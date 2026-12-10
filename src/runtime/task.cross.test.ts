// 対象:src/runtime/task.ts。replace / queue の pending と error(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { deferred, flush, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineTask } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

// ---- フォリオ自身の connect と style ----

// ---- Slot の中身の持ち主 ----

// ---- 実行時の SVG の xlink:href の束縛 ----

// ---- 描き直しの最中に何度変わっても subscribe は 1 回(RULES 5.1) ----

// ---- mount の props の型と、実行時の欠け ----

// ---- defineTask:replace で捨てた実行と queue の pending ----

type TaskView = { get(): { pending: boolean; error: string | null }; run(arg?: unknown): Promise<void> };

function taskStanza(mode: "replace" | "queue") {
  const gates: Array<ReturnType<typeof deferred<string>>> = [];
  const box: { task?: TaskView } = {};
  const S = (): StanzaDefinition => {
    const task = defineTask(async () => { const g = deferred<string>(); gates.push(g); return g.promise; }, { mode });
    return { view: html(jsx("p", { children: task.bind.pending })), connect: ({ use }) => { box.task = use(task); } };
  };
  return { S, gates, box };
}

// ---- 泡立たないイベント(focus / blur 以外) ----

// ---- 並べ替えは moveBefore があればそれを使う ----

// ---- CSS のシートは同じ定義で使い回される ----

// ---- 条件 × 一覧 × connect の境界 ----

// ---- フォリオと静的な DOM、createRoot の失敗、ストアの検査の対象 ----

// ---- フォリオが静的な DOM を自分のものとして扱わない ----

// ---- createRoot の巻き戻し ----

// ---- createRoot のストア検査の対象 ----

// ---- フォリオを止めた後の、mount 済みの defineStore のスタンザ ----

// ---- ストアの提供が終わったら、読んでいる mount の単位を止めて外す(RULES.md 9 章) ----

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

test("replace:捨てた実行が最後に終わっても、新しい実行の error が保たれ、pending は全部終わってから false になる", async () => {
  const { S, gates, box } = taskStanza("replace");
  track(mount(S, host()));
  const task = box.task!;
  const first = task.run();
  const second = task.run();   // first は捨てられる
  gates[1]!.reject(new Error("boom"));
  await second;
  assert.equal(task.get().error, "boom");   // pending は、捨てた first を実行中に数えるかが RULES 4.3 に無いので確かめない
  gates[0]!.resolve("late");
  await first;
  assert.deepEqual(task.get(), { pending: false, error: "boom" });
});

test("queue:失敗しても、待っている実行が残る間は pending が true で、最後に終わると false になる", async () => {
  const { S, gates, box } = taskStanza("queue");
  track(mount(S, host()));
  const task = box.task!;
  const first = task.run();
  const second = task.run();
  await flush();
  assert.equal(gates.length, 1);   // 2 つ目は待っている
  gates[0]!.reject(new Error("first failed"));
  await first;
  assert.deepEqual(task.get(), { pending: true, error: "first failed" });
  await flush();
  assert.equal(gates.length, 2);
  gates[1]!.resolve("ok");
  await second;
  assert.deepEqual(task.get(), { pending: false, error: null });
});
