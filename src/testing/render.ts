// マークアップのテスト用に、スタンザを初期値で描く。

import { collectDefs, defOf, type StanzaComponent } from "../define.ts";
import { renderStanza } from "../render.ts";

export function renderChildren(stanza: StanzaComponent) {
  const def = defOf(stanza);
  collectDefs(def);
  const rendered = renderStanza(def, false);
  const root = rendered.mounts[0]!.nodes[0]!;
  if (root.kind !== "element") throw new Error("根には要素を渡します");
  return { ...rendered, mounts: root.children.length ? [{ nodes: [...root.children] }] : [] };
}
