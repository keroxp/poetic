import { collectDefs, defOf, type StanzaComponent } from "./define.ts";
import { renderStanza } from "./render.ts";
import { defs } from "./runtime/context.ts";

/** mount と同じテンプレートを DOM や connect なしで検査する。既に使っている定義の番号は変えない。 */
export function checkView(stanza: StanzaComponent): void {
  const def = defOf(stanza);
  collectDefs(def, new Map(defs));
  renderStanza(def);
}
