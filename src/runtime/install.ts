// スタンザごとのテンプレートと CSS を文書に入れる(スタンザごとに 1 回)。

import { DEV } from "../env.ts";
import { type OutNode, type Rendered, toDOM } from "../render.ts";
import { listenFor } from "./events.ts";
import { keepsAtProperty } from "./support.ts";
import { reportViolation } from "./watch.ts";

/** スタンザごとの CSS(構築可能なスタイルシート)。スロットの所有者になって CSS が変わったら差し替える */
const sheets = new Map<string, CSSStyleSheet>();

/**
 * スタンザの CSS を入れるカスケードレイヤー。レイヤーの外にあるホストアプリの CSS は、詳細度に関係なくスタンザに勝つ
 * (スタンザの CSS は既定の見た目)。順序はランタイムが宣言しない。構築可能なシートは文書のシートより後ろに並ぶので、
 * ホストアプリが宣言したレイヤー(Tailwind v4 など)にはスタンザが勝つ。位置を決めたいホストアプリは、自分の宣言に poetic を書く
 * (@layer theme, base, poetic, components, utilities;)
 */
const LAYER = "poetic";

/** 描いた結果の、テンプレートと CSS を文書に入れる(スタンザごとに 1 回) */
export function install(rendered: Rendered) {
  for (const [id, node] of rendered.templates) {
    if (!stanzaNodes.has(id)) stanzaNodes.set(id, node);
    if (stanzaTemplates.has(id) || document.querySelector(`template[data-stanza-template="${CSS.escape(id)}"]`)) continue;
    const template = document.createElement("template");
    template.setAttribute("data-stanza-template", id);
    template.content.append(toDOM([node]));
    document.head.append(template);
    listenFor(template.content);
  }
  for (const { id, css: scoped, island } of rendered.styles) {
    // css.island の分はレイヤーの外に置き、Island の中に CSS を挿す外のライブラリと詳細度で勝負する
    const css = [scoped && `@layer ${LAYER} {\n${scoped}\n}`, island].filter(Boolean).join("\n");
    let sheet = sheets.get(id);
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheets.set(id, sheet);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } else if ((sheet as CSSStyleSheet & { source?: string }).source === css) continue;
    sheet.replaceSync(css);
    (sheet as CSSStyleSheet & { source?: string }).source = css;
    if (DEV) {
      const names = rendered.styleVars.find(v => v.id === id)?.names;
      if (names) checkRegistered(sheet, id, names);
    }
  }
}

/**
 * 開発時だけ:バインドしたカスタムプロパティの @property を、ブラウザが受け付けたか確かめる(syntax と initial-value が合わないと、
 * ブラウザは黙って規則を捨て、変数は子孫へ受け継がれる)。値は自前で判定せず、挿したシートに規則が残ったかをブラウザに聞く。
 * 外れていたら、開発時の DOM 変更検査と同じ道(違反の数と console.error)で通知する。例外にしないのは、ページは動くから(遅くなるだけ)。
 * @property を残さない環境(happy-dom)では確かめない。残るかどうかは keep で差し替えられる(テスト用)。
 */
export function checkRegistered(sheet: { cssRules: ArrayLike<unknown> }, id: string, names: readonly string[], keep: () => boolean = keepsAtProperty) {
  if (!keep()) return;
  const found = new Map<string, boolean>();
  const walk = (rules: ArrayLike<unknown>) => {
    for (const rule of Array.from(rules) as { name?: unknown; syntax?: unknown; inherits?: unknown; cssRules?: ArrayLike<unknown> }[]) {
      if (typeof rule.name === "string" && typeof rule.syntax === "string" && typeof rule.inherits === "boolean") found.set(rule.name, rule.inherits);
      if (rule.cssRules) walk(rule.cssRules);   // @layer、@scope、入れ子の中
    }
  };
  walk(sheet.cssRules);
  for (const name of names) {
    if (found.get(name) === false) continue;
    reportViolation(id, `style の ${name} の @property をブラウザが捨てました(syntax と initial-value を確かめます。${found.has(name) ? "inherits が false でもありません" : "規則が残っていません"})`);
  }
}

const stanzaTemplates = new Map<string, HTMLTemplateElement>();

/** 行に配置するスタンザの、描いた結果の木(ID → ルート要素)。<svg> や <math> の中の一覧で使う分を、後から作るために覚える */
const stanzaNodes = new Map<string, OutNode>();
/** <svg> や <math> の中に配置する行の中身(名前空間 → ID → 中身)。初めて使うときに 1 回だけ作る */
const foreignTemplates = new Map<string, Map<string, DocumentFragment>>();

/** 行に配置するスタンザの中身を、親の名前空間(HTML なら null)で作ったもの。クローンして使う */
export function stanzaContent(id: string, namespace: string | null): DocumentFragment {
  if (namespace === null) return stanzaTemplate(id).content;
  let byId = foreignTemplates.get(namespace);
  if (!byId) foreignTemplates.set(namespace, byId = new Map());
  let content = byId.get(id);
  if (!content) {
    const node = stanzaNodes.get(id);
    if (!node) throw new Error(`スタンザ ${id} のテンプレートが見つかりません`);
    // 文書の <template> と同じく、中身は動かない文書に置く。イベントの種類は install のときに覚えている
    const template = document.createElement("template");
    template.content.append(toDOM([node], namespace));
    byId.set(id, content = template.content);
  }
  return content;
}

function stanzaTemplate(id: string): HTMLTemplateElement {
  let template = stanzaTemplates.get(id);
  if (!template) {
    template = [...document.querySelectorAll("template[data-stanza-template]")].find(t => t.getAttribute("data-stanza-template") === id) as HTMLTemplateElement | undefined;
    if (!template) throw new Error(`スタンザ ${id} のテンプレートが見つかりません`);
    stanzaTemplates.set(id, template);
  }
  return template;
}
