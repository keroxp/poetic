// コマンド(createCommand の契約)を送り、受けているインスタンスの関数を呼ぶ。コマンドは状態に残らない一度きりの出来事。
// 受け手は文書に 1 組。受け手は connect の signal で解除されるので、ルートを止めると解除される。

import type { CommandContract } from "../define.ts";
import { guard } from "./error.ts";
import { userCode } from "./watch.ts";

interface Handler {
  /** 受けたスタンザの ID(例外を通知するときに使う) */
  stanza: string;
  fn: (arg: unknown) => void;
}

/** コマンド → 受けている関数(受けた順) */
const handlers = new Map<CommandContract<any>, Set<Handler>>();

/**
 * コマンドを送る。受けている関数を、受けた順にその場で呼ぶ。1 つが投げても残りは呼び、例外は受けたスタンザのものとして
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

/** コマンドを受ける。signal(connect のもの)で解除される。戻り値でも解除できる */
export function handleCommand(stanza: string, command: CommandContract<any>, fn: unknown, options: { signal?: unknown } | undefined): () => void {
  if (typeof fn !== "function") throw new TypeError(`${stanza}: コマンド ${command.name} の handle には関数を渡します`);
  const signal = options?.signal;
  if (!(signal instanceof AbortSignal)) throw new Error(`${stanza}: コマンド ${command.name} の handle には connect の signal を渡します(handle(fn, { signal }))`);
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
