import assert from "node:assert/strict";
import { test } from "node:test";
import { comboKeys } from "./settings.model.ts";

test("修飾キーと記号キーを分け、+ 自身も残す", () => {
  assert.deepEqual(comboKeys("Mod+Alt+Shift+ArrowLeft").map(k => k.label), ["Mod", "Alt", "Shift", "←"]);
  assert.deepEqual(comboKeys("Mod++").map(k => k.name), ["Mod", "+"]);
  assert.deepEqual(comboKeys("+"), [{ name: "+", label: "+" }]);
});
