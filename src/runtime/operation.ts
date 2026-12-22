// アクションの名前から関数を引く(自分のアクション、配置箇所で受け取った props、ストアのアクション)。

import type { Instance } from "./context.ts";

/** アクションの名前から関数を引く。@ で始まるなら配置箇所で受け取った propsの関数、^ で始まるならストアのアクション("^番号.名前")、~ で始まるならコンテキストの関数("~番号.名前")。 */
export function operation(inst: Instance, target: string): (...args: unknown[]) => void {
  let fn: unknown;
  if (target.startsWith("@")) fn = (inst.deps as Record<string, unknown> | undefined)?.[target.slice(1)];
  else if (target.startsWith("^")) {
    const dot = target.indexOf(".");
    fn = inst.stores[Number(target.slice(1, dot))]?.actions[target.slice(dot + 1)];
  }
  else if (target.startsWith("~")) {
    const dot = target.indexOf(".");
    const owner = inst.contextValues[Number(target.slice(1, dot))];
    const method = (owner as Record<string, unknown> | null | undefined)?.[target.slice(dot + 1)];
    if (typeof method === "function") return (...args: unknown[]) => (method as (...a: unknown[]) => unknown).apply(owner, args);
    fn = method;
  }
  else {
    // 自分のアクションは "番号.名前"(defineState ごとの番号。名前が同じでも取り違えない)。defineTask の実行は "$task番号"、defineCommand の送信は "$cmd番号"
    const dot = target.indexOf(".");
    fn = dot < 0 ? inst.actions.at(-1)?.[target] : inst.actions[Number(target.slice(0, dot))]?.[target.slice(dot + 1)];
  }
  if (typeof fn !== "function") throw new Error(`${inst.def.id}: アクション参照 ${target} がありません`);
  return fn as (...args: unknown[]) => void;
}
