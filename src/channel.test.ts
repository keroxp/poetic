import assert from "node:assert/strict";
import { test } from "node:test";
import { createChannel, color, dimension, fontFamily, image, isColor, keyword, num, percent, px, text } from "./channel.ts";

test("数値の CSS 変数は範囲に丸め、単位を付ける", () => {
  assert.equal(num({ min: 0, max: 1, default: 1 }).format(1.5), "1");
  assert.equal(num({ min: 0, max: 10, default: 1 }).format(0.1 + 0.2), "0.3");
  assert.equal(num({ min: 100, max: 900, default: 400, integer: true }).format(651.4), "651");
  assert.equal(px({ min: 0, max: 32, default: 8 }).format(12.6), "13px");
  assert.equal(dimension("rem", { min: 0, max: 4, default: 1 }).format(1.25), "1.25rem");
  assert.equal(dimension("deg", { min: -360, max: 360, default: 0 }).format(-400), "-360deg");
  assert.equal(dimension("ms", { min: 0, max: 1000, default: 200 }).format(150), "150ms");
  assert.equal(percent({ min: 0, max: 100, default: 50 }).format(33.3333333), "33.333333%");
  assert.throws(() => num({ min: 0, max: 1, default: 0 }).format(NaN), /数値以外/);
  assert.throws(() => dimension("px;" as never, { min: 0, max: 1, default: 0 }), /単位ではありません/);
});

test("color は色の形だけを受け付ける", () => {
  for (const ok of ["#fff", "#ffff", "#245cc5", "#245cc580", "RebeccaPurple", "transparent", "currentColor", "rgb(1 2 3)", "rgba(1, 2, 3, .5)", "hsl(210deg 50% 40% / 0.8)", "oklch(70% 0.1 250)", "lab(50% 20 -30)", "color(display-p3 1 0.5 0)", "hwb(none 10% 20%)"]) {
    assert.ok(isColor(ok), ok);
  }
  for (const bad of ["#ggg", "#12345", "red; background: url(x)", "rgb(1 2 3) }", "rgb(var(--x) 2 3)", "url(x)", "color(foo 1 2 3)", "rgb(1 2)", "expression(alert(1))", ""]) {
    assert.ok(!isColor(bad), bad);
  }
  const c = color({ default: "#000" });
  assert.equal(c.format(" #fff "), "#fff");
  assert.throws(() => c.format("red;x:y"), /色ではない/);
  assert.throws(() => color({ default: "nope" }), /色ではない/);
});

test("fontFamily は総称名を残し、ほかを文字列にする", () => {
  const f = fontFamily({ default: ["sans-serif"] });
  assert.equal(f.format(["Hiragino Sans", "Noto \"Sans\"", "Sans-Serif"]), `"Hiragino Sans", "Noto \\"Sans\\"", sans-serif`);
  assert.throws(() => f.format([]), /書体名の配列/);
  assert.throws(() => f.format("serif" as never), /書体名の配列/);
});

test("keyword、text、image", () => {
  const k = keyword(["solid", "dashed"], { default: "solid" });
  assert.equal(k.format("dashed"), "dashed");
  assert.throws(() => k.format("dotted" as never), /候補にない/);
  assert.throws(() => keyword(["a;b"], { default: "a;b" }), /識別子/);

  const t = text({ default: "", maxLength: 10 });
  assert.equal(t.format(`a"b\\c\nd`), `"a\\"b\\\\c\\a d"`);
  assert.throws(() => t.format("x".repeat(11)), /長すぎます/);

  const i = image({ default: null });
  assert.equal(i.format(null), "none");
  assert.equal(i.format("/bg.png"), `url("/bg.png")`);
  assert.equal(i.format("https://example.com/a\").png"), `url("https://example.com/a\\").png")`);
  assert.match(i.format("data:image/png;base64,AAAA"), /^url\("data:image\/png/);
  assert.throws(() => i.format("javascript:alert(1)"), /使えない URL/);
  assert.throws(() => i.format("data:text/html,<b>"), /使えない URL/);
});

test("チャネルの var() は既定値をフォールバックにする", () => {
  const theme = createChannel("theme", { accent: color({ default: "#245cc5" }), font: fontFamily({ default: ["system-ui", "sans-serif"] }), radius: dimension("rem", { min: 0, max: 2, default: 0.5 }) });
  assert.equal(theme.var("accent"), "var(--theme-accent, #245cc5)");
  assert.equal(theme.var("font"), "var(--theme-font, system-ui, sans-serif)");
  assert.equal(theme.var("radius"), "var(--theme-radius, 0.5rem)");
});
