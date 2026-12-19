// 例外の境界:起動した後の知らせの中で書き手のコードが投げた例外を、スタンザごとに閉じ込めて onError(なければ reportError)に送る。
// createRoot と mount の中で投げられた例外は、ここに来ずに呼び出し元に投げる。

import type { ChannelWrite } from "../channel.ts";
import type { ContextEntry } from "../define.ts";

/** 例外が起きた場所。start は一覧の行や条件で後から置いたスタンザの起動(connect を含む)、command は命令の受け手の関数 */
export type ErrorPhase = "render" | "subscribe" | "event" | "channel" | "start" | "command";
export interface ErrorInfo {
  /** 例外が起きたスタンザの ID。チャネルやバッチ全体の例外は "root" */
  readonly stanza: string;
  readonly phase: ErrorPhase;
}
export interface RootOptions {
  /** 文書の <html> に値を写すチャネル。 */
  channels?: readonly ChannelWrite[];
  /** ルート配下のすべての mount とその子孫へ提供する静的な依存。 */
  context?: readonly ContextEntry<any>[];
  /**
   * 知らせの中(状態やストアが変わったあとの描き直し、subscribe の関数、宣言したイベントの操作、外の値からのチャネルの書き込み、
   * 後から置いたスタンザの起動)で投げられた例外を受け取る。渡さなければ reportError(なければ console.error)に送る。
   * createRoot と mount の中で投げられた例外は、ここに来ずに呼び出し元に投げる
   */
  onError?: (error: unknown, info: ErrorInfo) => void;
}
/** createRoot で渡された onError(ルートが止まると外す) */
let errorSink: RootOptions["onError"];

export function setErrorSink(sink: RootOptions["onError"]) {
  errorSink = sink;
}

function defaultReport(error: unknown, info?: ErrorInfo) {
  const report = (globalThis as { reportError?: (error: unknown) => void }).reportError;
  if (report) report(error);
  else console.error(info ? `[stanza] ${info.stanza}: ${info.phase} で例外が起きました` : "[stanza] onError が例外を投げました", error);
}

/** 例外を閉じ込めて知らせる(境界)。onError が投げたら、その例外は既定の送り先へ */
export function fail(stanza: string, phase: ErrorPhase, error: unknown) {
  reportTo(errorSink, stanza, phase, error);
}

function reportTo(sink: RootOptions["onError"], stanza: string, phase: ErrorPhase, error: unknown) {
  const info: ErrorInfo = Object.freeze({ stanza, phase });
  if (!sink) return defaultReport(error, info);
  try { sink(error, info); } catch (thrown) { defaultReport(thrown); }
}

/** 書き手のコードを境界の中で呼ぶ。投げたら fail に送り、呼び出し元には戻さない */
export function guard(stanza: string, phase: ErrorPhase, fn: () => void) {
  try { fn(); } catch (error) { fail(stanza, phase, error); }
}

/** Promise が決着する前にルートが交代しても、配達時の onError に知らせる。 */
export function guardEvent(stanza: string, fn: () => unknown) {
  const sink = errorSink;
  try {
    const result = fn();
    if (result && typeof result === "object" && "then" in result) {
      Promise.resolve(result).catch(error => reportTo(sink, stanza, "event", error));
    }
  } catch (error) { reportTo(sink, stanza, "event", error); }
}
