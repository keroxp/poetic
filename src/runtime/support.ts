// 対応ブラウザの下限を、入口(createRoot)で調べる(W20)。
// 下限は README.md と RULES.md に書いた版:Chrome / Edge 120、Firefox 146、Safari 17.4(決めた根拠は notes/design.md)。
// 版は読まず、必須の機能が使えるかを調べる(古いブラウザは、黙って効かない CSS や未定義の関数で壊れるより、ここで分かる例外にする)。
// @layer(Chrome 99、Firefox 97、Safari 15.4)と @property(Chrome 85、Firefox 128、Safari 16.4)は @scope より古いので、@scope が使えれば使える
// (調べない。テスト用の DOM 実装 happy-dom も、この 2 つは構築可能なシートに残さない)。
// CSS の入れ子は css.island(書き手のセレクタを [data-island] { … } の中に入れ子にする)が使う。Chrome 118〜119 は @scope があって入れ子がないので、
// 別に調べる(nestingKept)。
// 無くても動くもの(moveBefore、popover、command/commandfor)は調べない。

/** 必須の機能。ok が偽なら使えない */
const FEATURES: { name: string; need: string; ok: () => boolean }[] = [
  { name: "@scope", need: "Chrome / Edge 118、Firefox 146、Safari 17.4", ok: () => ruleKept("@scope (a) to (b) { c { color: red } }") },
  { name: "CSS の入れ子", need: "Chrome / Edge 120、Firefox 117、Safari 17.2", ok: () => nestingKept() },
  { name: "adoptedStyleSheets", need: "Chrome / Edge 73、Firefox 101、Safari 16.4", ok: () => typeof CSSStyleSheet === "function" && "adoptedStyleSheets" in document && typeof CSSStyleSheet.prototype.replaceSync === "function" },
  { name: "AbortSignal.any", need: "Chrome / Edge 116、Firefox 124、Safari 17.4", ok: () => typeof AbortSignal.any === "function" },
  { name: "Object.hasOwn", need: "Chrome / Edge 93、Firefox 92、Safari 15.4", ok: () => typeof Object.hasOwn === "function" },
  { name: "Array.prototype.findLast", need: "Chrome / Edge 97、Firefox 104、Safari 15.4", ok: () => typeof Array.prototype.findLast === "function" },
  { name: "structuredClone", need: "Chrome / Edge 98、Firefox 94、Safari 15.4", ok: () => typeof structuredClone === "function" },
];

/** CSS の規則を構築可能なスタイルシートに読ませ、捨てられずに残るか(知らない @ 規則は黙って捨てられる) */
function ruleKept(css: string): boolean {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet.cssRules.length === 1;
  } catch {
    return false;
  }
}

/**
 * 型セレクタで始まる入れ子の規則(a { b { … } })が残るか。Chrome 112〜119 と Safari 16.5〜17.1 は `&` で始まる入れ子は読むが、
 * 型セレクタで始まる入れ子は捨てる(CSS.supports("selector(&)") は真。css.island の書き手のセレクタが黙って消える)。
 * `&` で始まる入れ子も読めない実装(happy-dom、入れ子の前のブラウザ)は、ここでは判断しない(入れ子の前のブラウザは @scope の判定が先に落ちる)。
 */
function nestingKept(): boolean {
  const nested = (css: string): number | undefined => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return (sheet.cssRules[0] as CSSGroupingRule | undefined)?.cssRules?.length;
  };
  try {
    if (nested("a { b { color: red } }") === 1) return true;
    return nested("a { & b { color: red } }") !== 1;
  } catch {
    return false;
  }
}

let keeps: boolean | undefined;
/**
 * この環境は、構築可能なシートに @property を残すか(開発時の登録の確認が意味を持つか)。happy-dom は残さない(規則を捨てる)ので、確認を飛ばす。
 * 実際のブラウザは、有効な @property を CSSPropertyRule として残す
 */
export function keepsAtProperty(): boolean {
  if (keeps === undefined) keeps = ruleKept(`@property --poetic-probe { syntax: "<number>"; inherits: false; initial-value: 0 }`);
  return keeps;
}

let checked = false;

/** 必須の機能がなければ、足りない機能と対応ブラウザの下限を書いた例外を投げる。成功は覚えて、2 回目からは調べない */
export function assertSupported(): void {
  if (checked) return;
  const missing = FEATURES.filter(feature => { try { return !feature.ok(); } catch { return true; } });
  if (missing.length) {
    throw new Error(`このブラウザは Poetic の対応外です。使えない機能: ${missing.map(f => `${f.name}(${f.need})`).join("、")}。対応は Chrome / Edge 120、Firefox 146、Safari 17.4 以降です`);
  }
  checked = true;
}

/** テスト用:覚えた結果を捨てる */
export function resetSupportCheck(): void { checked = false; }
