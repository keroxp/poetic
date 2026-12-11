// 持ち主の判定:ある要素がどのスタンザのものか、スタンザの根の要素を置いた側はどれか、mount の置き先として正しいか。

import type { Def } from "../define.ts";

/**
 * mount の置き先は、どのスタンザも描いていない要素(静的な HTML、既存のコードの要素)か、島(Island)の中だけ。
 * スタンザが描いた要素の中に置くと、描き直しで消されたり、持ち主の判定が二重になったりする
 */
export function checkPlacement(def: Def, element: Element) {
  const owner = ownerElement(element);
  if (!owner) return;
  const island = element.closest("[data-island]");
  if (island && owner.contains(island)) return;   // 持ち主のスタンザの島の中(中身はスタンザの外)
  throw new Error(`${def.id}: mount の置き先 <${element.localName}> は、スタンザ ${owner.getAttribute("data-stanza")} が描いた要素の中です。置けるのは、静的な HTML か既存のコードの要素、島(Island)の中だけです`);
}

/** root の中で、自分(root のスタンザ)が持つ要素だけを集める。入れ子のスタンザと、島(Island)の中は含めない。 */
export function owned(root: Element, selector: string): Element[] {
  const all = [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
  return all.filter(el => ownerElement(el) === root && !islandInside(root, el));
}

/** el が、root の中にある島(Island)の中にあるか。root ごと外の島の中に mount されている場合は数えない(その島は root の持ち物ではない)。 */
export function islandInside(root: Element, el: Element): boolean {
  const island = el.parentElement?.closest("[data-island]");
  return Boolean(island) && (island === root || root.contains(island!));
}

/**
 * el を持つスタンザの根の要素(el がスタンザの根なら el 自身)。
 * 差し込み口(data-slot)の要素は、それを書いたスタンザ(置かれた側)のもの。
 * 差し込み口の中身は、その差し込み口を持つスタンザを置いた側のもの。
 */
export function ownerElement(el: Element): Element | null {
  const hit = el.closest("[data-stanza], [data-slot]");
  if (!hit || hit.hasAttribute("data-stanza")) return hit;
  if (hit === el) return el.parentElement && ownerElement(el.parentElement);   // 差し込み口の要素そのもの
  const host = ownerElement(hit);   // 差し込み口を持つスタンザ(置かれた側)
  return host && placementOwner(host);
}

/** スタンザの根の要素を置いた側(親)のスタンザの根の要素。差し込み口の直下なら、中身の持ち主。 */
export function placementOwner(stanzaRoot: Element): Element | null {
  const parent = stanzaRoot.parentElement;
  if (!parent) return null;
  if (parent.hasAttribute("data-slot")) {
    const host = ownerElement(parent);   // 差し込み口を持つスタンザ
    return host && placementOwner(host);
  }
  return ownerElement(parent);
}

/** root が直接持つ子のスタンザの根の要素。 */
export function ownedStanzas(root: Element): Element[] {
  return [...root.querySelectorAll("[data-stanza]")].filter(el => placementOwner(el) === root);
}
