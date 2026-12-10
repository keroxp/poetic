// use(rows):一覧の行の要素と、行の中の ref を引く。

import type { RefMarker, RowsLive } from "../define.ts";
import type { Instance } from "./context.ts";
import { eachSite, rowRef } from "./each.ts";
import { handleOf, islandOf } from "./handle.ts";

/** use(rows):一覧の行の要素と、行の中の ref を引く。 */
export function rowsLive(inst: Instance, index: number): RowsLive {
  // 一覧が present の付いた要素の中にあって、いまは置かれていないなら、行はない(空の一覧と同じに扱う)
  const container = () => eachSite(inst, index)?.container;
  const rowElement = (key: string) => eachSite(inst, index)?.byKey.get(key);
  const checkRef = (ref: RefMarker) => {
    if (ref.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザの ref です`);
  };
  return {
    element(key) {
      const el = rowElement(key);
      return el && handleOf(el);
    },
    ref(key: string, ref: RefMarker): never {
      checkRef(ref);
      const row = rowElement(key);
      if (!row) return undefined as never;
      const el = rowRef(inst, row, ref.name);
      if (el && ref.tag === "island") return islandOf(el) as never;   // 島は生の要素
      return (el && handleOf(el)) as never;
    },
    keyOf(event, ref) {
      if (ref) checkRef(ref);
      const box = container();
      if (!box) return undefined;
      let inRef = !ref;
      for (let el = event.target instanceof Element ? event.target : null; el && el !== box; el = el.parentElement) {
        if (ref && el.getAttribute("data-ref") === ref.name) inRef = true;
        if (el.parentElement === box) {
          const key = el.getAttribute("data-key");
          return key !== null && inRef ? key : undefined;
        }
      }
      return undefined;
    },
  };
}
