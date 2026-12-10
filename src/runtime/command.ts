// 命令(createCommand の契約)を送り、受けているスタンザの関数を呼ぶ。命令は状態に残らない一度きりの出来事。
// 受け手は文書に 1 組(フォリオは文書に 1 つ)。受け手は connect の signal で外れるので、フォリオの stop で残らない。

import type { CommandContract } from "../define.ts";
import { guard } from "./error.ts";
import { userCode } from "./watch.ts";

interface Handler {
  /** 受けたスタンザの ID(例外を知らせるときに使う) */
  stanza: string;
  fn: (arg: unknown) => void;
}

/** 命令 → 受けている関数(受けた順) */
const handlers = new Map<CommandContract<any>, Set<Handler>>();

/**
 * 命令を送る。受けている関数を、受けた順にその場で呼ぶ。1 つが投げても残りは呼び、例外は受けたスタンザのものとして
 * onError に送る(送った側には投げない)。呼んでいる途中で外れた受け手は呼ばない
 */
export function sendCommand(command: CommandContract<any>, arg: unknown): void {
  const set = handlers.get(command);
  if (!set) return;
  for (const handler of [...set]) {
    if (!set.has(handler)) continue;
    guard(handler.stanza, "command", () => userCode(() => handler.fn(arg)));
  }
}

/** 命令を受ける。signal(connect のもの)で外れる。戻り値でも外せる */
export function handleCommand(stanza: string, command: CommandContract<any>, fn: unknown, options: { signal?: unknown } | undefined): () => void {
  if (typeof fn !== "function") throw new TypeError(`${stanza}: 命令 ${command.name} の handle には関数を渡します`);
  const signal = options?.signal;
  if (!(signal instanceof AbortSignal)) throw new Error(`${stanza}: 命令 ${command.name} の handle には connect の signal を渡します(handle(fn, { signal }))`);
  if (signal.aborted) return () => {};
  let set = handlers.get(command);
  if (!set) handlers.set(command, set = new Set());
  const handler: Handler = { stanza, fn: fn as (arg: unknown) => void };
  set.add(handler);
  const off = () => {
    signal.removeEventListener("abort", off);
    set!.delete(handler);
    if (!set!.size && handlers.get(command) === set) handlers.delete(command);
  };
  signal.addEventListener("abort", off, { once: true });
  return off;
}
