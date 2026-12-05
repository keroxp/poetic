import assert from "node:assert/strict";
import { test } from "node:test";
import { attrText } from "./attr.ts";

test("URL 属性だけを検査し、許可した URL の表記を保つ", () => {
  for (const url of ["../doc", "/docs", "#section", "//example.test/doc", "https://example.test/doc", "mailto:info@example.test", "tel:0123"]) {
    assert.equal(attrText("a", "href", url), url);
  }
  assert.equal(attrText("a", "HREF", "javascript:"), null);
  assert.equal(attrText("a", "xlink:href", "javascript:"), null);
  assert.equal(attrText("form", "action", "custom:form"), null);
  assert.equal(attrText("button", "formAction", "custom:form"), null);
  assert.equal(attrText("a", "data-url", "custom:doc"), "custom:doc");
});

test("画像用の data URL は画像の読み込み先でだけ使える", () => {
  const image = "data:image/svg+xml,%3Csvg%2F%3E";
  assert.equal(attrText("img", "src", image), image);
  assert.equal(attrText("iframe", "src", image), null);
  assert.equal(attrText("a", "href", image), null);
  assert.equal(attrText("img", "src", "data:text/plain,hello"), null);
});

test("複数の URL を取る属性は、各候補を検査する", () => {
  const images = "data:image/svg+xml,%3Csvg%2F%3E 1x, /large.svg 2x";
  assert.equal(attrText("img", "srcset", images), images);
  assert.equal(attrText("img", "srcset", "/small.svg, /large.svg 2x"), "/small.svg, /large.svg 2x");
  assert.equal(attrText("link", "imageSrcSet", "/small.svg 1x, custom:large 2x"), null);
  assert.equal(attrText("a", "ping", "/one /two"), "/one /two");
  assert.equal(attrText("a", "ping", "/one custom:two"), null);
});
