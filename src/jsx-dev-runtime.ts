// 開発用の JSX 変換が渡す位置を木に付ける。スタンザに渡す props や DOM には出さない。
import { JSX_LOCATION } from "./define.ts";
import { jsx, type Child } from "./jsx-runtime.ts";
export { Fragment, type JSX } from "./jsx-runtime.ts";

interface Source { fileName: string; lineNumber: number; columnNumber?: number }

export function jsxDEV(type: unknown, props: Record<string, unknown>, key?: unknown, _static?: boolean, source?: Source, _self?: unknown): Child {
  const node = jsx(type, props, key);
  if (source && node && typeof node === "object") {
    const { fileName, lineNumber, columnNumber } = source;
    const location = `${fileName}:${lineNumber}${columnNumber === undefined ? "" : ":" + columnNumber}`;
    Object.assign(node, { [JSX_LOCATION]: location });
    if ("kind" in node && node.kind === "when") Object.assign(node.child, { [JSX_LOCATION]: location });
  }
  return node;
}
