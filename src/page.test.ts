import assert from "node:assert/strict";
import { test } from "node:test";
import { transformStanza } from "./vite.ts";
import { defOf, html, registerPage, registerStanza, write } from "./define.ts";
import { oneOf, type ChannelValue } from "./channel.ts";

const fail = (message: string): never => { throw new Error(message); };
const page = (body: string) => `import { html } from "poetic";\n${body}`;

test("ページは default export の関数宣言に ID を付けて登録する", () => {
  const out = transformStanza(page("export default function Page(): void { html(<html />); }"), "/p/index.page.tsx", "p/index.page.tsx", fail);
  assert.match(out, /__stanzaRegisterPage\("p\/index\.page\.tsx#default", Page\)/);
});

test("ページが関数宣言でない、または html を呼ばないときはエラーにする", () => {
  const run = (code: string) => () => transformStanza(page(code), "/p/index.page.tsx", "p/index.page.tsx", fail);
  assert.throws(run("export default 1;"), /export default function Page/);
  assert.throws(run("export default function () { html(<html />); }"), /export default function Page/);
  assert.throws(run("export default function Page() { }"), /html/);
  assert.throws(run("export default function Page(props: unknown) { html(<html />); }"), /引数は取りません/);
});

test("write はページの定義関数の中だけで呼べる", () => {
  const channel = { name: "c" } as ChannelValue<{ k: ReturnType<typeof oneOf> }>;
  const stanza = function Stanza() { write(channel as never, {} as never, (() => ({})) as never); };
  registerStanza("t#Stanza", stanza, false);
  assert.throws(() => defOf(stanza), /ページの定義関数だけ/);
  const bad = function Bad() { html({} as never); html({} as never); };
  registerPage("t#Bad", bad);
  assert.throws(() => defOf(bad), /html は 1 回だけ/);
});
