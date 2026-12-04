/** 属性の値を文字列にする。aria-* と data-* は "true"/"false"、それ以外の真偽値は属性の有無。null は属性を消す。 */
export function attrText(name: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean" && !/^(aria|data)-/.test(name)) return value ? "" : null;
  return String(value);
}
