// 実行: npm test(リポジトリのルートで)
import assert from "node:assert/strict";
import test from "node:test";
import { close, emptyTabs, move, open, pin, restore, selectByDigit, type TabsState } from "./tabs-model.ts";

const state = (tabs: string[], active: string | null = tabs[0] ?? null, preview: string | null = null): TabsState => ({ tabs, active, preview });

test("プレビューで開いた文書は、次のプレビューで同じ位置に置き換わる", () => {
  let s = open(emptyTabs(), "a", { pin: true });
  s = open(s, "b");
  s = open(s, "c");
  assert.deepEqual(s, state(["a", "c"], "c", "c"));
});

test("固定したタブはプレビューで置き換わらない", () => {
  let s = open(emptyTabs(), "a");
  s = pin(s, "a");
  s = open(s, "b");
  assert.deepEqual(s, state(["a", "b"], "b", "b"));
});

test("固定で開くと、選択中のタブの右に入る", () => {
  const s = open(state(["a", "b", "c"], "a"), "x", { pin: true });
  assert.deepEqual(s.tabs, ["a", "x", "b", "c"]);
  assert.equal(s.active, "x");
});

test("開いているプレビュー文書を固定で開き直すと固定される", () => {
  const s = open(state(["a", "b"], "a", "b"), "b", { pin: true });
  assert.deepEqual(s, state(["a", "b"], "b", null));
});

test("何も変わらない操作は同じ値を返す(UI が描画を省けるように)", () => {
  const s = state(["a", "b"], "a", "b");
  assert.equal(open(s, "a"), s);
  assert.equal(pin(s, "a"), s);
  assert.equal(close(s, "zzz"), s);
});

test("選択中のタブを閉じると右隣、右端なら左隣を選ぶ", () => {
  assert.equal(close(state(["a", "b", "c"], "b"), "b").active, "c");
  assert.equal(close(state(["a", "b", "c"], "c"), "c").active, "b");
  assert.equal(close(state(["a"], "a"), "a").active, null);
});

test("選択していないタブを閉じても選択は変わらない", () => {
  assert.equal(close(state(["a", "b", "c"], "a"), "c").active, "a");
});

test("タブの移動。自分の前後へのドロップは何もしない", () => {
  const s = state(["a", "b", "c", "d"]);
  assert.deepEqual(move(s, "a", 3).tabs, ["b", "c", "a", "d"]);
  assert.deepEqual(move(s, "d", 0).tabs, ["d", "a", "b", "c"]);
  assert.equal(move(s, "b", 1), s);
  assert.equal(move(s, "b", 2), s);
});

test("数字キーでの選択: 9 は最後のタブ、範囲外は変えない", () => {
  const s = state(["a", "b", "c"]);
  assert.equal(selectByDigit(s, 2).active, "b");
  assert.equal(selectByDigit(s, 9).active, "c");
  assert.equal(selectByDigit(s, 5), s);
});

test("壊れた保存データからの復元", () => {
  assert.deepEqual(restore(null), emptyTabs());
  assert.deepEqual(restore({ tabs: ["a", "a", 3, "b"], active: "zzz", preview: "b" }), state(["a", "b"], "a", "b"));
});
