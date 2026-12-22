// use(rows):一覧の行の要素と、行の中の ref を引く。

import type { RefMarker, RowsLive } from "../define.ts";
import type { Instance } from "./context.ts";
import { keyPath, rowByKey, rowRef, siteOfContainer } from "./each.ts";
import { handleOf, islandOf } from "./handle.ts";

/** use(rows):一覧の行の要素と、行の中の ref を引く。行の中の一覧は、外側からのキーの列で引く。 */
export function rowsLive(inst: Instance, index: number): RowsLive<string | readonly string[]> {
  // 一覧が present の付いた要素の中にあって、いまは配置されていないなら、行はない(空の一覧と同じに扱う)
  const checkRef = (ref: RefMarker) => {
    if (ref.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザの ref です`);
  };
  return {
    element(key) {
      const el = rowByKey(inst, index, key);
      return el && handleOf(el);
    },
    ref(key: string | readonly string[], ref: RefMarker): never {
      checkRef(ref);
      const row = rowByKey(inst, index, key);
      if (!row) return undefined as never;
      const el = rowRef(inst, row, ref.name);
      if (el && ref.tag === "island") return islandOf(el) as never;   // Island は DOM 要素
      return (el && handleOf(el)) as never;
    },
    keyOf(event, ref) {
      if (ref) checkRef(ref);
      let inRef = !ref;
      for (let el = event.target instanceof Element ? event.target : null; el && el !== inst.root; el = el.parentElement) {
        if (ref && el.getAttribute("data-ref") === ref.name) inRef = true;
        const parent = el.parentElement;
        if (parent && el.hasAttribute("data-key") && siteOfContainer(inst, parent, index)) {
          return inRef ? keyPath(inst, index, el) : undefined;
        }
      }
      return undefined;
    },
  };
}
