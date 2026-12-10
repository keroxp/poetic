// 定義ごとのテンプレートと CSS を文書に入れる(定義ごとに 1 回)。

import { type Rendered, toDOM } from "../render.ts";
import { listenFor } from "./events.ts";

/** 定義ごとの CSS(構築可能なスタイルシート)。差し込み口の持ち主になって CSS が変わったら差し替える */
const sheets = new Map<string, CSSStyleSheet>();

/**
 * スタンザの CSS を入れるカスケードレイヤー。レイヤーの外にある導入先の CSS は、詳細度に関係なくスタンザに勝つ
 * (スタンザの CSS は既定の見た目)。順序はランタイムが宣言しない。構築可能なシートは文書のシートより後ろに並ぶので、
 * 導入先が宣言したレイヤー(Tailwind v4 など)にはスタンザが勝つ。位置を決めたい導入先は、自分の宣言に poetic を書く
 * (@layer theme, base, poetic, components, utilities;)
 */
const LAYER = "poetic";

/** 描いた結果の、テンプレートと CSS を文書に入れる(定義ごとに 1 回) */
export function install(rendered: Rendered) {
  for (const [id, node] of rendered.templates) {
    if (stanzaTemplates.has(id) || document.querySelector(`template[data-stanza-template="${CSS.escape(id)}"]`)) continue;
    const template = document.createElement("template");
    template.setAttribute("data-stanza-template", id);
    template.content.append(toDOM([node]));
    document.head.append(template);
    listenFor(template.content);
  }
  for (const { id, css: scoped, island } of rendered.styles) {
    // css.island の分はレイヤーの外に置き、島の中に CSS を挿す外のライブラリと詳細度で勝負する
    const css = [scoped && `@layer ${LAYER} {\n${scoped}\n}`, island].filter(Boolean).join("\n");
    let sheet = sheets.get(id);
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheets.set(id, sheet);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } else if ((sheet as CSSStyleSheet & { source?: string }).source === css) continue;
    sheet.replaceSync(css);
    (sheet as CSSStyleSheet & { source?: string }).source = css;
  }
}

const stanzaTemplates = new Map<string, HTMLTemplateElement>();

export function stanzaTemplate(id: string): HTMLTemplateElement {
  let template = stanzaTemplates.get(id);
  if (!template) {
    template = [...document.querySelectorAll("template[data-stanza-template]")].find(t => t.getAttribute("data-stanza-template") === id) as HTMLTemplateElement | undefined;
    if (!template) throw new Error(`スタンザ ${id} のテンプレートが見つかりません`);
    stanzaTemplates.set(id, template);
  }
  return template;
}
