// コンテキスト(createContext / defineContext。依存性注入)。値は createRoot / mount の時点で解決し、再描画は起こさない。

import { ContextContract, type ContextEntry } from "../define.ts";

/** ContextEntry の配列を、base を引き継いだ Map にまとめる。同じ配列内の重複は例外にする。 */
export function buildContextMap(
  entries: readonly ContextEntry<any>[] | undefined,
  base?: Map<ContextContract<any>, unknown>,
): Map<ContextContract<any>, unknown> | undefined {
  if (entries === undefined) return base;
  if (!Array.isArray(entries)) throw new TypeError("context には [ctx.provide(値), …] の配列を渡します");
  if (!entries.length) return base;
  const map = new Map<ContextContract<any>, unknown>(base);
  const seen = new Set<ContextContract<any>>();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || !(entry.context instanceof ContextContract) || !("value" in entry)) {
      throw new TypeError("context の要素には ctx.provide(値) を渡します");
    }
    if (seen.has(entry.context)) throw new Error(`コンテキスト ${entry.context.name} が重複しています`);
    seen.add(entry.context);
    map.set(entry.context, entry.value);
  }
  return map;
}

/** マウント時にコンテキストの値を解決する。提供がなければ既定値を使い、それもなければ例外にする。 */
export function resolveContext(
  id: string,
  contract: ContextContract<any>,
  contexts: Map<ContextContract<any>, unknown> | undefined,
): unknown {
  if (contexts?.has(contract)) return contexts.get(contract);
  if (contract.hasDefault) return contract.defaultValue;
  throw new Error(`${id}: コンテキスト ${contract.name} が提供されていません。createRoot({ context: [${contract.name}.provide(…)] }) または mount(…, { context: […] }) で提供します`);
}
