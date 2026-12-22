// defineTask の実行(replace / queue / drop)。

import type { Def } from "../define.ts";
import type { Instance } from "./context.ts";
import { operation } from "./operation.ts";

/**
 * defineTask の実行。状態(TaskStatus)を書き、終わったら done / fail のアクションを呼ぶ。
 * replace は前の実行を中断して結果を捨て、queue は前が終わるのを待ち、drop は実行中なら呼び出しを捨てる。
 */
export function createTask(inst: Instance, task: Def["tasks"][number]): (arg?: unknown) => Promise<void> {
  const cell = inst.states[task.state]!;
  let running = 0;          // 実行中の数(queue で待っているものを含む)
  let latest = 0;           // 最後に始めた実行の番号(replace で古い結果を捨てる)
  let current: AbortController | undefined;
  let tail: Promise<void> = Promise.resolve();
  const set = (next: { pending: boolean; error: string | null }) => {
    const prev = cell.get() as { pending: boolean; error: string | null };
    if (prev.pending !== next.pending || prev.error !== next.error) cell.set(next);
  };
  const once = async (arg: unknown, id: number) => {
    if (inst.signal.aborted) { running--; return; }   // queue で待っている間にインスタンスが止まった
    const controller = new AbortController();
    if (task.mode === "replace") { current?.abort(); current = controller; }
    const signal = AbortSignal.any([inst.signal, controller.signal]);
    let result: unknown, failure: unknown, failed = false;
    try { result = await task.fn(arg, { signal }); } catch (error) { failure = error; failed = true; }
    running--;
    const stale = inst.signal.aborted || signal.aborted || (task.mode === "replace" && id !== latest);
    if (stale) { if (!inst.signal.aborted && running === 0) set({ pending: false, error: (cell.get() as { error: string | null }).error }); return; }
    if (failed) {
      const message = failure instanceof Error ? failure.message : String(failure);
      set({ pending: running > 0, error: message });
      if (task.fail) operation(inst, task.fail)(message);
    } else {
      set({ pending: running > 0, error: null });
      if (task.done) operation(inst, task.done)(result);
    }
  };
  return (arg?: unknown) => {
    if (inst.signal.aborted) return Promise.resolve();
    if (task.mode === "drop" && running > 0) return Promise.resolve();
    const id = ++latest;
    running++;
    set({ pending: true, error: (cell.get() as { error: string | null }).error });
    if (task.mode === "queue") {
      const run = tail.then(() => once(arg, id));
      tail = run.catch(() => {});   // done / fail のアクションが投げても、待っている次の実行は続ける(投げた分は run の呼び出し元に返る)
      return run;
    }
    return once(arg, id);
  };
}
