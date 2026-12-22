// ランタイムのモジュールとテストの対応が崩れていないかの確認。モジュール <名前>.ts には、同じ名前のテスト(<名前>.test.ts、
// または <名前>.<由来>.test.ts)が対応する。専用のテストを持たないモジュールは、下の表に、代わりに確かめているテストを書く。
// モジュールを足したら、同じ名前のテストを足すか、この表に理由つきで足す。構成は notes/design.md の 14 章。
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";

const dir = new URL(".", import.meta.url);

/** 専用のテストを持たないモジュール → 代わりに確かめているテストと、その理由 */
const INDIRECT: Record<string, string> = {
  "index.ts": "公開 API のエントリーポイント(再エクスポートだけ)。root.test.ts / mount.test.ts が公開の API から確かめる",
  "context.ts": "型と、文書に 1 つの状態の置き場(関数を持たない)。どのテストからも使われる",
  "deps.ts": "子に渡す props と、バインディングを受け取る子の再描画の判定。mount.test.ts(props)と each.test.ts(行のスタンザ)、update.connect.test.ts の renders(バインディングが変わらない子は再描画しない)で確かめる",
  "start.ts": "インスタンスの初期化の順序。connect.test.ts(初期化の順序)、store.test.ts(共有ストアの購読)、when.test.ts / each.test.ts(子の初期化)で確かめる",
};

test("runtime の各モジュールに、対応するテストがあるか、間接に確かめる理由が表にある", () => {
  const files = readdirSync(dir);
  const modules = files.filter(f => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const tests = files.filter(f => f.endsWith(".test.ts"));
  const missing = modules.filter(m => {
    const name = m.slice(0, -3);
    return !tests.some(t => t === `${name}.test.ts` || t.startsWith(`${name}.`)) && !(m in INDIRECT);
  });
  assert.deepEqual(missing, [], `対応するテストのないモジュール:${missing.join(", ")}`);
});

test("表にあるモジュールは実在し、専用のテストを持つものは表に残っていない", () => {
  const files = readdirSync(dir);
  for (const m of Object.keys(INDIRECT)) {
    assert.ok(files.includes(m), `${m} が runtime/ にありません。表から外します`);
    const name = m.slice(0, -3);
    assert.ok(!files.some(t => t.startsWith(`${name}.`) && t.endsWith(".test.ts")), `${m} には専用のテストができました。表から外します`);
  }
});

test("テストは、対応するモジュールの名前で始まる(どのモジュールのテストか、ファイル名から分かる)", () => {
  const files = readdirSync(dir);
  const names = new Set(files.filter(f => f.endsWith(".ts") && !f.endsWith(".test.ts")).map(f => f.slice(0, -3)));
  const orphan = files.filter(f => f.endsWith(".test.ts") && f !== "modules.test.ts" && !names.has(f.split(".")[0]!));
  assert.deepEqual(orphan, [], `対応するモジュールのないテスト:${orphan.join(", ")}`);
});
