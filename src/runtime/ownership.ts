// 所有者の判定:ある要素がどのスタンザのものか、スタンザの親スタンザはどれか、マウント先として正しいか。

import type { Def } from "../define.ts";

/**
 * マウント先は、どのスタンザも描いていない要素(静的な HTML、既存のコードの要素)か、Island の中だけ。
 * スタンザが描いた要素の中にマウントすると、再描画で消されたり、所有者の判定が二重になったりする
 */
export function checkPlacement(def: Def, element: Element) {
  const owner = ownerElement(element);
  if (!owner) return;
  const island = element.closest("[data-island]");
  if (island && owner.contains(island)) return;   // 所有者のスタンザの Island の中(中身はスタンザの外)
  throw new Error(`${def.id}: マウント先 <${element.localName}> は、スタンザ ${owner.getAttribute("data-stanza")} が描いた要素の中です。マウントできるのは、静的な HTML か既存のコードの要素、Island の中だけです`);
}

/** root の中で、自分(root のスタンザ)が持つ要素だけを集める。入れ子のスタンザと、Island の中は含めない。 */
export function owned(root: Element, selector: string): Element[] {
  const all = [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
  return all.filter(el => ownerElement(el) === root && !islandInside(root, el));
}

/** el が、root の中にある Island の中にあるか。root ごと外の Island の中に mount されている場合は数えない(その Island の所有者は root ではない)。 */
export function islandInside(root: Element, el: Element): boolean {
  const island = el.parentElement?.closest("[data-island]");
  return Boolean(island) && (island === root || root.contains(island!));
}

/**
 * el を持つスタンザのルート要素(el がスタンザのルート要素なら el 自身)。
 * スロット(data-slot)の要素は、それを書いたスタンザ(受け取ったスタンザ)のもの。
 * スロットの子要素は、そのスロットを持つスタンザの親スタンザのもの。
 */
export function ownerElement(el: Element): Element | null {
  const hit = el.closest("[data-stanza], [data-slot]");
  if (!hit || hit.hasAttribute("data-stanza")) return hit;
  if (hit === el) return el.parentElement && ownerElement(el.parentElement);   // スロットの要素そのもの
  const host = ownerElement(hit);   // スロットを持つスタンザ(受け取ったスタンザ)
  return host && placementOwner(host);
}

/** 親スタンザのルート要素。スロットの直下なら、子要素の所有者。 */
export function placementOwner(stanzaRoot: Element): Element | null {
  const parent = stanzaRoot.parentElement;
  if (!parent) return null;
  if (parent.hasAttribute("data-slot")) {
    const host = ownerElement(parent);   // スロットを持つスタンザ
    return host && placementOwner(host);
  }
  return ownerElement(parent);
}

/** root が直接持つ子のスタンザのルート要素。 */
export function ownedStanzas(root: Element): Element[] {
  return [...root.querySelectorAll("[data-stanza]")].filter(el => placementOwner(el) === root);
}
