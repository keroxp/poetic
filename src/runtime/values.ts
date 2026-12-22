// バインディングのパス(ソースとフィールド)から、いまの値を引く。派生の値は 1 回の再描画の間だけ覚える。

import { type Source, applyTest, applyTransform, dig, parsePath } from "../define.ts";
import type { Instance } from "./context.ts";
import type { Rec } from "./table.ts";
import { rowItem, rowsOf } from "./each.ts";

export function shallowEqual(a: object, b: object): boolean {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** 一覧と派生の値のソースの、いまの値。 */
export function sourceAt(inst: Instance, source: Source): object {
  if (typeof source === "number") return inst.states[source]!.get();
  if (source !== "needs") return inst.stores[Number(source.slice(1))]!.get();
  return inst.deps ?? {};
}

export function deriveAt(inst: Instance, index: number): object {
  const cache = inst.deriveRound;
  const hit = cache?.get(index);
  if (hit) return hit;
  const derive = inst.def.derives[index]!;
  const value = derive.fn(sourceAt(inst, derive.state));
  cache?.set(index, value);
  return value;
}

/** data-bind / data-on の値のパス(Binding.path)から、いまの値を引く。is(…) / not() の比較と map(…) / when(…) の変換も当てる。 */
export function valueAt(inst: Instance, el: Element, path: string, rec?: Rec): unknown {
  const parsed = rec?.parsed ?? parsePath(path);
  const raw = rawValueAt(inst, el, parsed.source, parsed.key, path, rec);
  let tested: unknown;
  if (parsed.test?.bind === undefined) {
    tested = applyTest(parsed, raw);
  } else {
    const other = parsePath(parsed.test.bind);
    if (rec?.eq) moveBucket(rec, raw);
    tested = applyTest({ test: { not: parsed.test.not, bind: true } }, raw, rawValueAt(inst, el, other.source, other.key, parsed.test.bind));
  }
  return applyTransform(inst.def, parsed, tested);
}

/** 「行の値と比べる」バインディングを、こちら側の値のグループに載せ替える。 */
function moveBucket(rec: Rec, value: unknown) {
  const eq = rec.eq!;
  if (Object.is(eq.value, value)) return;
  const old = eq.group.byValue.get(eq.value);
  if (old) { old.delete(rec); if (!old.size) eq.group.byValue.delete(eq.value); }
  let bucket = eq.group.byValue.get(value);
  if (!bucket) eq.group.byValue.set(value, bucket = new Set());
  bucket.add(rec);
  eq.value = value;
}

/** アクションの引数の値。バインディングのパスか、名前付きの値(argPath が "%7B" で始めて書いたもの) */
export function argValue(inst: Instance, el: Element, text: string): unknown {
  if (!text.startsWith("%7B")) return valueAt(inst, el, text);
  const spec = JSON.parse(decodeURIComponent(text)) as Record<string, { b?: string; v?: unknown }>;
  const value: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(spec)) value[key] = entry.b !== undefined ? valueAt(inst, el, entry.b) : entry.v;
  return value;
}

export function rawValueAt(inst: Instance, el: Element, source: string, key: string | undefined, path: string, rec?: Rec): unknown {
  if (source === "n" && key !== undefined) {
    const dot = key.indexOf(".");
    const value = inst.deps?.[dot < 0 ? key : key.slice(0, dot)];
    return dot < 0 ? value : dig(value, key.slice(dot + 1));
  }
  if (source.startsWith("s")) return dig(inst.stores[Number(source.slice(1))]!.get(), key);
  if (source.startsWith("d")) return dig(deriveAt(inst, Number(source.slice(1))), key);
  if (source.startsWith("r")) {
    const at = rec?.at;
    const item = at && at.site.index === Number(source.slice(1)) ? rowsOf(inst, at.site)?.get(at.key) : rowItem(inst, el, Number(source.slice(1)));
    if (!item) throw new Error(`${inst.def.id}: 行の項目が見つかりません(${path})`);
    return dig(item, key);
  }
  return dig(inst.states[Number(source)]!.get(), key);
}
