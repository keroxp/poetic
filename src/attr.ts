const URL_ATTRIBUTES = new Set([
  "href", "xlink:href", "src", "action", "formaction", "poster", "cite", "data",
  "background", "longdesc", "manifest", "codebase", "classid", "usemap",
]);
const URL_BASE = "https://stanza.invalid/";

export function allowedURL(text: string, allowContact: boolean, allowImageData: boolean): boolean {
  let url: URL;
  try {
    url = new URL(text, URL_BASE);
  } catch {
    return false;
  }
  if (url.protocol === "http:" || url.protocol === "https:") return true;
  if (allowContact && (url.protocol === "mailto:" || url.protocol === "tel:")) return true;
  return allowImageData && url.protocol === "data:" && /^image\/[a-z0-9.+-]+[;,]/i.test(url.pathname);
}

function allowedSrcset(text: string, allowImageData: boolean): boolean {
  // 候補の URL は空白で終わる。途中のコンマは data: など URL 自体にも現れる。
  const candidate = /[,\t\n\f\r ]*([^\t\n\f\r ]+)/gy;
  for (let match = candidate.exec(text); match; match = candidate.exec(text)) {
    const url = match[1]!;
    if (!allowedURL(url.replace(/,+$/, ""), false, allowImageData)) return false;
    if (url.endsWith(",")) continue;
    const comma = text.indexOf(",", candidate.lastIndex);
    const end = comma < 0 ? text.length : comma;
    // 幅・密度の指定に括弧は要らない。候補の区切りが曖昧になる値は捨てる。
    if (/[()]/.test(text.slice(candidate.lastIndex, end))) return false;
    candidate.lastIndex = end;
  }
  return true;
}

/**
 * 属性の値を文字列にする。未設定の値(null / undefined)と許可されない URL は属性を省く。
 * 真偽値は aria-* / data-* では "true" / "false"、それ以外の属性では属性の有無("" / null)にする。
 * data-* / aria-* で「true のときだけ付ける」などが要るときは Binding.when("", null) / when("true", null) を使う。
 */
export function attrText(tag: string, name: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const attribute = name.toLowerCase();
  const text = typeof value === "boolean" && !/^(aria|data)-/.test(attribute) ? (value ? "" : null) : String(value);
  if (text === null) return null;
  if (URL_ATTRIBUTES.has(attribute)) {
    const allowContact = attribute === "href" || attribute === "xlink:href";
    const allowImageData = attribute === "src" && tag.toLowerCase() === "img";
    return allowedURL(text, allowContact, allowImageData) ? text : null;
  }
  if (attribute === "srcset" || attribute === "imagesrcset") {
    return allowedSrcset(text, true) ? text : null;
  }
  if (attribute === "ping") {
    return text.split(/[\t\n\f\r ]+/).every(url => allowedURL(url, false, false)) ? text : null;
  }
  return text;
}

/**
 * style={{ "--x": … }} の値(カスタムプロパティ)を CSS の値の文字列にする。書けるのは有限の数値だけ(null と undefined は外す)。
 * 文字列を許すと「;」や「}」で CSS を壊せるので、channel.ts の finite と同じく数値以外は例外にする。
 */
export function styleVarText(name: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`style の ${name} に有限の数値以外が渡されました: ${String(value)}`);
  return Object.is(value, -0) ? "0" : String(value);
}
