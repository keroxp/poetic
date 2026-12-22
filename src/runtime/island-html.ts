/// <reference path="../trusted-types.d.ts" />
// Island への HTML の書き込み。ブラウザの Sanitizer API(Element.setHTML)があればそれに任せ、なければ同じ方針の最小の消し方に落とす。
// 方針:ブラウザが必ず消す「XSS になりうるもの」(script、on* 属性、javascript: の URL など)に、下の要素の一覧を足したものだけを消す。
// Sanitizer には「消す要素の一覧だけ」の設定を渡す(許可の一覧は渡さない)ので、class や img など安全なものは、ブラウザでも落ちに落ちずに残る。

export type NativeSetHTML = (this: Element, html: string, options?: { sanitizer: unknown }) => void;

/** 文字列の HTML を DOMParser に渡すための内部ポリシー。入力を通すだけで外には出さない(Trusted Types を強制する配信でも動くように) */
let parsePolicy: TrustedTypePolicy | null | undefined;
function parseInput(html: string): string {
  if (parsePolicy === undefined) {
    try { parsePolicy = window.trustedTypes?.createPolicy("poetic-island-parse", { createHTML: input => input }) ?? null; }
    catch { parsePolicy = null; }   // 配信側のポリシー名の許可リストに無い。このときは文字列のまま渡す(強制されていれば DOMParser が例外にする)
  }
  return (parsePolicy ? parsePolicy.createHTML(html) : html) as string;
}

/** ブラウザの既定に足して消す要素(フレーム、プラグイン、文書の設定、style)。script は既定で消える(フォールバックでも消す) */
const EXTRA_REMOVED = ["iframe", "frame", "frameset", "object", "embed", "applet", "base", "link", "meta", "style", "noscript", "noembed", "noframes"];
const REMOVED_ELEMENTS = new Set(["script", ...EXTRA_REMOVED]);
/** SVG で消す要素。名前は HTML パーサが大文字小文字を直したあとの localName */
const SVG_REMOVED = new Set(["script", "foreignObject", "use", "animate", "animateMotion", "animateTransform", "set"]);
/** URL を取る属性。javascript: を外す */
const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "xlink:href", "data", "poster", "background", "cite", "longdesc", "manifest", "ping", "srcset"]);
/** 検査のとき、ブラウザが読み飛ばす空白と制御文字を除く */
const SCHEME_NOISE = /[\u0000-\u0020\u00a0\u1680\u180e\u2000-\u2029\u205f\u3000]/g;

function sanitizeNode(parent: ParentNode): void {
  for (const el of [...parent.querySelectorAll("*")]) {
    const name = el.localName;
    const svg = el.namespaceURI === "http://www.w3.org/2000/svg";
    // SVG の animate / set は href を javascript: に書き換えられるので、要素ごと消す(ブラウザの unsafe の処理も同じ)
    if (REMOVED_ELEMENTS.has(name) || svg && SVG_REMOVED.has(name)) { el.remove(); continue; }
    for (const attr of [...el.attributes]) {
      const attrName = attr.name.toLowerCase();
      const dangerous = attrName.startsWith("on")
        || attrName === "srcdoc"
        || URL_ATTRIBUTES.has(attrName) && /^(?:(?:javascript|vbscript):|data:text\/html)/i.test(attr.value.replace(SCHEME_NOISE, ""));
      if (dangerous) el.removeAttribute(attr.name);
    }
    if (el instanceof HTMLTemplateElement) sanitizeNode(el.content);   // template の中身は querySelectorAll に出ない
  }
}

/** 要素にもともとある Element.setHTML(ブラウザの Sanitizer API)。Island の setHTML で上書きする前に控える */
export function nativeSetHTML(el: Element): NativeSetHTML | undefined {
  const native = (el as Element & { setHTML?: NativeSetHTML }).setHTML;
  return typeof native === "function" ? native : undefined;
}

/** 「消す要素の一覧だけ」の Sanitizer。1 回だけ作る。Sanitizer がなければ null */
let sanitizer: { ctor: unknown; value: unknown } | undefined;
function nativeSanitizer(): unknown {
  const Ctor = (globalThis as { Sanitizer?: new (config: object) => unknown }).Sanitizer;
  if (sanitizer && sanitizer.ctor === Ctor) return sanitizer.value;
  const value = Ctor ? new Ctor({ removeElements: EXTRA_REMOVED }) : null;
  sanitizer = { ctor: Ctor, value };   // Sanitizer が差し替わったら作り直す(テスト用)
  return value;
}

/** HTML の文字列を、Sanitizer 既定の方針で消してから Island の中身にする。native があればそれに任せる */
export function setSanitizedHTML(el: Element, html: string, native: NativeSetHTML | undefined): void {
  if (native) {
    const configured = nativeSanitizer();
    if (configured) native.call(el, html, { sanitizer: configured });
    else native.call(el, html);
    return;
  }
  const doc = new DOMParser().parseFromString(parseInput(`<body>${html}</body>`), "text/html");
  sanitizeNode(doc.body);
  // 出力は innerHTML を経ずに、作った木を移す(Trusted Types の対象にならない)
  el.replaceChildren(...[...doc.body.childNodes].map(node => el.ownerDocument.importNode(node, true)));
}
