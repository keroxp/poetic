// JSX に書ける HTML の属性名とイベント名(許可の一覧)。型(jsx-runtime.ts の JSX)と、実行時の検査(render.ts)が読む。
// 属性名は HTML の名前のまま(class、for、readonly、tabindex)。React の名前(className、htmlFor、readOnly)は書けない。
// ハイフンを含む名前(data-*、aria-*、http-equiv)は TypeScript の JSX が照合しないので、ここには書かない。
// SVG と MathML、カスタム要素(名前にハイフン)は、要素の一覧がないので照合しない。

/** どの HTML 要素にも書ける属性(style は書けない) */
export const GLOBAL_ATTRS = [
  "accesskey", "autocapitalize", "autocorrect", "autofocus", "class", "contenteditable", "dir", "draggable", "enterkeyhint",
  "exportparts", "hidden", "id", "inert", "inputmode", "is", "itemid", "itemprop", "itemref", "itemscope", "itemtype", "lang",
  "nonce", "part", "popover", "role", "slot", "spellcheck", "tabindex", "title", "translate", "writingsuggestions",
] as const;

const MEDIA = ["src", "crossorigin", "preload", "autoplay", "loop", "muted", "controls"] as const;
const FORM_SUBMIT = ["formaction", "formenctype", "formmethod", "formnovalidate", "formtarget"] as const;

/** 要素ごとの属性(GLOBAL_ATTRS に足すもの)。ここにない HTML 要素は GLOBAL_ATTRS だけ */
export const ELEMENT_ATTRS = {
  a: ["href", "target", "download", "ping", "rel", "hreflang", "type", "referrerpolicy"],
  area: ["alt", "coords", "shape", "href", "target", "download", "ping", "rel", "referrerpolicy"],
  audio: [...MEDIA],
  base: ["href", "target"],
  blockquote: ["cite"],
  button: ["command", "commandfor", "disabled", "form", ...FORM_SUBMIT, "name", "popovertarget", "popovertargetaction", "type", "value"],
  canvas: ["width", "height"],
  col: ["span"],
  colgroup: ["span"],
  data: ["value"],
  del: ["cite", "datetime"],
  details: ["name", "open"],
  dialog: ["open", "closedby"],
  embed: ["src", "type", "width", "height"],
  fieldset: ["disabled", "form", "name"],
  form: ["action", "autocomplete", "enctype", "method", "name", "novalidate", "target", "rel"],
  iframe: ["src", "srcdoc", "name", "sandbox", "allow", "allowfullscreen", "width", "height", "referrerpolicy", "loading"],
  img: ["alt", "src", "srcset", "sizes", "crossorigin", "usemap", "ismap", "width", "height", "referrerpolicy", "decoding", "loading", "fetchpriority"],
  input: [
    "accept", "alt", "autocomplete", "capture", "checked", "dirname", "disabled", "form", ...FORM_SUBMIT, "height", "list", "max", "maxlength",
    "min", "minlength", "multiple", "name", "pattern", "placeholder", "popovertarget", "popovertargetaction", "readonly", "required", "size",
    "src", "step", "type", "value", "width",
  ],
  ins: ["cite", "datetime"],
  label: ["for"],
  li: ["value"],
  link: ["href", "crossorigin", "rel", "as", "media", "hreflang", "type", "sizes", "imagesrcset", "imagesizes", "referrerpolicy", "integrity", "blocking", "color", "disabled", "fetchpriority"],
  map: ["name"],
  meta: ["name", "content", "charset", "media"],
  meter: ["value", "min", "max", "low", "high", "optimum"],
  object: ["data", "type", "name", "form", "width", "height"],
  ol: ["reversed", "start", "type"],
  optgroup: ["disabled", "label"],
  option: ["disabled", "label", "selected", "value"],
  output: ["for", "form", "name"],
  progress: ["value", "max"],
  q: ["cite"],
  script: ["src", "type", "nomodule", "async", "defer", "crossorigin", "integrity", "referrerpolicy", "blocking", "fetchpriority"],
  select: ["autocomplete", "disabled", "form", "multiple", "name", "required", "size"],
  slot: ["name"],
  source: ["type", "media", "src", "srcset", "sizes", "width", "height"],
  style: ["media", "blocking"],
  td: ["colspan", "rowspan", "headers"],
  template: ["shadowrootmode", "shadowrootdelegatesfocus", "shadowrootclonable", "shadowrootserializable"],
  textarea: ["autocomplete", "cols", "dirname", "disabled", "form", "maxlength", "minlength", "name", "placeholder", "readonly", "required", "rows", "wrap"],
  th: ["colspan", "rowspan", "headers", "scope", "abbr"],
  time: ["datetime"],
  track: ["default", "kind", "label", "src", "srclang"],
  video: [...MEDIA, "poster", "playsinline", "width", "height"],
} as const satisfies Partial<Record<keyof HTMLElementTagNameMap, readonly string[]>>;

/**
 * イベント名(DOM のイベント名そのまま、小文字)。JSX には on + イベント名(onclick、onkeydown、ondblclick)と書く。
 * 書く名前は DOM の onclick プロパティと同じだが、値は文字列ではなく Actions / defineHandler のハンドルで、実行時には使わない。
 * 1 つのイベントに書き方は 1 つ。React の名前(onClick、onDoubleClick)は書けない
 */
export const EVENTS = [
  "abort", "animationcancel", "animationend", "animationiteration", "animationstart", "auxclick", "beforeinput", "beforematch", "beforetoggle",
  "blur", "cancel", "canplay", "canplaythrough", "change", "click", "close", "command", "compositionend", "compositionstart", "compositionupdate",
  "contextlost", "contextmenu", "contextrestored", "copy", "cuechange", "cut", "dblclick", "drag", "dragend", "dragenter", "dragleave", "dragover",
  "dragstart", "drop", "durationchange", "emptied", "ended", "error", "focus", "focusin", "focusout", "formdata", "fullscreenchange",
  "fullscreenerror", "gotpointercapture", "input", "invalid", "keydown", "keypress", "keyup", "load", "loadeddata", "loadedmetadata", "loadstart",
  "lostpointercapture", "mousedown", "mouseenter", "mouseleave", "mousemove", "mouseout", "mouseover", "mouseup", "paste", "pause", "play",
  "playing", "pointercancel", "pointerdown", "pointerenter", "pointerleave", "pointermove", "pointerout", "pointerover", "pointerrawupdate",
  "pointerup", "progress", "ratechange", "reset", "resize", "scroll", "scrollend", "securitypolicyviolation", "seeked", "seeking", "select",
  "selectionchange", "selectstart", "slotchange", "stalled", "submit", "suspend", "timeupdate", "toggle", "touchcancel", "touchend", "touchmove",
  "touchstart", "transitioncancel", "transitionend", "transitionrun", "transitionstart", "volumechange", "waiting", "wheel",
] as const satisfies readonly (keyof HTMLElementEventMap)[];

const EVENT_SET: ReadonlySet<string> = new Set(EVENTS);

/** onX={…} の on の後ろ(小文字)から DOM のイベント名。書けない名前なら undefined */
export function eventName(name: string): string | undefined {
  return EVENT_SET.has(name) ? name : undefined;
}

/** React の書き方 → HTML の書き方(実行時のエラーの文面に使う) */
export const REACT_NAMES: Readonly<Record<string, string>> = {
  className: "class", htmlFor: "for", readOnly: "readonly", tabIndex: "tabindex", maxLength: "maxlength", minLength: "minlength",
  contentEditable: "contenteditable", spellCheck: "spellcheck", autoFocus: "autofocus", autoComplete: "autocomplete",
  colSpan: "colspan", rowSpan: "rowspan", crossOrigin: "crossorigin", encType: "enctype", noValidate: "novalidate",
  inputMode: "inputmode", enterKeyHint: "enterkeyhint", accessKey: "accesskey", srcSet: "srcset", dateTime: "datetime",
  onDoubleClick: "ondblclick",
};

/**
 * フォームの値の属性。HTML では初期値(defaultValue / defaultChecked / defaultSelected)で、
 * defineInitial で 1 回だけ入れられる。<input> の value / checked はバインディングも書け(プロパティのバインディング)、
 * <select> の value と <textarea> の中身 / value もバインドできる。<option> の selected は初期値か定数だけ。
 */
export const INITIAL_ATTRS = {
  input: ["value", "checked"],
  option: ["selected"],
} as const satisfies Record<string, readonly string[]>;

/** 要素ハンドルとバインディングで、ユーザーが編集する値ではなく固定の value 属性として扱う input の type。file は "" の解除だけ許す */
export const FIXED_VALUE_TYPES: ReadonlySet<string> = new Set(["checkbox", "radio", "hidden", "button", "submit", "reset", "image", "file"]);

export function isInitialAttr(tag: string, name: string): boolean {
  return (INITIAL_ATTRS as Record<string, readonly string[]>)[tag]?.includes(name.toLowerCase()) ?? false;
}
