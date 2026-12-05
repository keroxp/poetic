// stanza の Vite プラグイン。
// - スタンザの関数宣言と Page に ID(「モジュールのパス#定義名」)を付ける
// - useRef("tag") に変数名を差し込む(useRef("name", "tag"))。use* が定義関数の最上位の const 以外にあればエラー
// - 定義関数の中の css`…` を、同じ意味の css({ raw: […] }, …) に書き下す
// - html(…) の中の呼び出しに /* @__PURE__ */ を付ける(rows.map(…) などを束から消せるように)
// - ブラウザ向けの束では、html(…) と css(…) を標準の tree-shaking で消す(manualPureFunctions)
// - Page から HTML を作る(開発サーバーでは要求のたびに、ビルドでは仮想の HTML を入口にする)

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, parseSync, type Plugin, type ViteDevServer } from "vite";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const ENTRY = "?stanza-entry";
const CSS = ".stanza.css";   // index.page.tsx.stanza.css → そのページの CSS
const PAGE_FILE = "index.page.tsx";

type Node = { type: string; start: number; end: number; [key: string]: any };

export interface StanzaOptions {
  /** ビルドする Page のファイル(root からの相対パス) */
  pages?: string[];
}

export function stanza(options: StanzaOptions = {}): Plugin {
  let root = process.cwd();
  // ビルド時の評価に使う一時的な開発サーバー。複数のページを同時に読むので、作る約束を 1 つだけ持つ
  let inner: Promise<ViteDevServer> | undefined;
  let devServer: ViteDevServer | undefined;

  const renderFor = async (server: ViteDevServer, pageFile: string) => {
    const page = await server.ssrLoadModule(pageFile);
    const { renderPage } = await server.ssrLoadModule("poetic/stanza/render");
    return renderPage(page.default) as { html: string; css: string };
  };

  // スタンザの CSS は、ページの隣の仮想の CSS ファイルとして <link> で読ませる。
  // ビルドでは Vite が、<head> の他の <link>(shared.css など)とまとめて 1 つの CSS にする
  const pageHtml = async (server: ViteDevServer, pageFile: string) => {
    const { html } = await renderFor(server, pageFile);
    const url = "/" + path.relative(root, pageFile).split(path.sep).join("/");
    const head = `<link rel="stylesheet" href="${url}${CSS}">\n<script type="module" src="${url}${ENTRY}"></script>\n`;
    if (!html.includes("</head>")) throw new Error(`${pageFile}: <head> がありません`);
    return html.replace("</head>", head + "</head>");
  };

  const innerServer = () => inner ??= createServer({
    configFile: false, root, logLevel: "error", appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    plugins: [stanza()],
  });

  const virtualHtml = (pageFile: string) => path.join(path.dirname(pageFile), "index.html");

  return {
    name: "poetic-stanza",
    enforce: "pre",

    config(_, env) {
      const config: Record<string, unknown> = {
        resolve: {
          alias: [
            { find: /^poetic\/stanza\/jsx-runtime$/, replacement: path.join(SRC, "jsx-runtime.ts") },
            { find: /^poetic\/stanza\/jsx-dev-runtime$/, replacement: path.join(SRC, "jsx-dev-runtime.ts") },
            { find: /^poetic\/stanza\/runtime$/, replacement: path.join(SRC, "runtime.ts") },
            { find: /^poetic\/stanza\/render$/, replacement: path.join(SRC, "render.ts") },
            { find: /^poetic\/stanza$/, replacement: path.join(SRC, "index.ts") },
          ],
        },
        oxc: { jsx: { runtime: "automatic", importSource: "poetic/stanza" } },
      };
      if (env.command === "build" && options.pages?.length) {
        const base = path.resolve(_.root ?? process.cwd());
        config.build = {
          rolldownOptions: {
            input: Object.fromEntries(options.pages.map(p => [p, virtualHtml(path.resolve(base, p))])),
            // html(…) と css`…` はブラウザでは何もしない。結果を使わない呼び出しを、引数の JSX と文字列ごと消してよいと伝える
            treeshake: { manualPureFunctions: ["html", "css"] },
          },
        };
      }
      return config;
    },

    configResolved(config) {
      root = config.root;
    },

    configureServer(server) {
      devServer = server;
      server.middlewares.use(async (req, res, next) => {
        try {
          const pathname = new URL(req.url ?? "/", "http://x").pathname;
          const dir = pathname.endsWith("/") ? pathname : pathname.endsWith("/index.html") ? pathname.slice(0, -"index.html".length) : null;
          if (!dir) return next();
          const pageFile = path.join(root, dir, PAGE_FILE);
          if (!existsSync(pageFile)) return next();
          const html = await server.transformIndexHtml(req.url!, await pageHtml(server, pageFile));
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(html);
        } catch (error) {
          next(error);
        }
      });
    },

    resolveId(id) {
      // 開発サーバーは <link> の要求に ?direct などを付けるので、クエリを除いて見る
      const [bare, query] = id.split("?") as [string, string | undefined];
      if (bare.endsWith(CSS)) return (bare.startsWith(root) ? bare : path.join(root, bare)) + (query ? `?${query}` : "");
      if (options.pages?.some(p => virtualHtml(path.resolve(root, p)) === id)) return id;
      return null;
    },

    async load(id) {
      if (id.endsWith(ENTRY)) {
        const file = "/" + path.relative(root, id.slice(0, -ENTRY.length)).split(path.sep).join("/");
        return `import page from ${JSON.stringify(file)};\nimport { boot } from "poetic/stanza/runtime";\nboot(page);\n`;
      }
      const bare = id.split("?")[0]!;
      if (bare.endsWith(CSS)) {
        const pageFile = bare.slice(0, -CSS.length);
        // 開発サーバーでは自分自身で、ビルドでは一時的な開発サーバーで評価する
        const server = this.environment?.mode === "dev" && devServer ? devServer : await innerServer();
        return (await renderFor(server, pageFile)).css;
      }
      const page = options.pages?.map(p => path.resolve(root, p)).find(p => virtualHtml(p) === id);
      if (page) return pageHtml(await innerServer(), page);
      return null;
    },

    async buildEnd() {
      await (await inner)?.close();
      inner = undefined;
    },

    transform(code, id) {
      const file = id.split("?")[0]!;
      if (!/\.[jt]sx?$/.test(file) || file.includes("/node_modules/") || file.startsWith(SRC)) return null;
      if (!code.includes("poetic/stanza") || (!isStanzaFile(file) && !/\bPage\(/.test(code))) return null;
      return transformStanza(code, file, path.relative(root, file).split(path.sep).join("/"), message => this.error(message));
    },
  };
}

/** ID を差し込み、css`…` を書き下し、html の中の条件式を確かめる。単体でも試せるように切り出している。 */
export function transformStanza(code: string, file: string, relative: string, fail: (message: string) => never): string {
  const parsed = parseSync(file, code, { lang: file.endsWith("x") ? "tsx" : "ts" });
  if (parsed.errors.length) return code;   // 構文エラーは後段に任せる
  const program = parsed.program as unknown as Node;

  const allowedPages = new Map<Node, string>();   // Page の呼び出し → 変数名
  for (const statement of program.body as Node[]) {
    const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (declaration?.type === "VariableDeclaration" && declaration.kind === "const") {
      for (const d of declaration.declarations as Node[]) {
        if (isPageCall(d.init) && d.id.type === "Identifier") allowedPages.set(d.init, d.id.name);
      }
    }
    if (statement.type === "ExportDefaultDeclaration" && isPageCall(statement.declaration)) {
      allowedPages.set(statement.declaration, "default");
    }
  }

  const edits: { start: number; end: number; text: string }[] = [];
  let usesWhen = false;
  function transformDefinition(fn: Node, locals: Map<string, string>, imported = false) {
    const body = fn.body?.type === "BlockStatement" ? (fn.body.body as Node[]) : [];

    // use* の宣言は、定義関数の最上位で const に代入する。useRef には変数名を差し込む
    const declaring = new Set(USE_TOOLS.map(tool => locals.get(tool)).filter((name): name is string => Boolean(name)));
    const placed = new Set<Node>();
    for (const statement of body) {
      if (statement.type !== "VariableDeclaration" || statement.kind !== "const") continue;
      for (const d of statement.declarations as Node[]) {
        const init = d.init as Node | null;
        if (init?.type !== "CallExpression" || init.callee.type !== "Identifier" || !declaring.has(init.callee.name)) continue;
        placed.add(init);
        if (init.callee.name !== locals.get("useRef")) continue;
        if (d.id.type !== "Identifier") fail(`${relative}: useRef の戻り値は 1 つの変数に代入します(const button = useRef("button"))`);
        const first = (init.arguments as Node[])[0];
        if (!first) fail(`${relative}: useRef にタグ名を渡します(useRef("button"))`);
        edits.push({ start: first.start, end: first.start, text: `${JSON.stringify(d.id.name)}, ` });
      }
    }
    walk(fn.body, node => {
      if (node.type === "CallExpression" && node.callee.type === "Identifier" && declaring.has(node.callee.name) && !placed.has(node)) {
        fail(`${relative}: ${node.callee.name}(…) は定義関数の最上位で const に代入します。React のフックではなく、定義のときに 1 回だけ動く宣言です`);
      }
    });

    for (const statement of body) {
      if (statement.type !== "ExpressionStatement") continue;
      const e = statement.expression as Node;
      if (e.type === "CallExpression" && e.callee.type === "Identifier" && e.callee.name === locals.get("html")) {
        if (imported) edits.push({ start: e.start, end: e.start, text: "/* @__PURE__ */ " });
        const { whens, chooses } = checkConditions(e, relative, fail);
        // `束縛 && <X />` を when(束縛, <X />) にする。条件が束縛なら、実行中に出し入れする
        for (const logical of whens) {
          const op = code.indexOf("&&", logical.left.end);
          edits.push({ start: logical.start, end: logical.start, text: `/* @__PURE__ */ ${WHEN}(` });
          edits.push({ start: op, end: op + 2, text: "," });
          edits.push({ start: logical.end, end: logical.end, text: ")" });
          usesWhen = true;
        }
        // `束縛 ? <A /> : <B />` を choose(束縛, <A />, <B />) にする(when を 2 つ、条件を反転して並べる)
        for (const conditional of chooses) {
          const question = code.indexOf("?", conditional.test.end);
          const colon = code.indexOf(":", conditional.consequent.end);
          edits.push({ start: conditional.start, end: conditional.start, text: `/* @__PURE__ */ ${CHOOSE}(` });
          edits.push({ start: question, end: question + 1, text: "," });
          edits.push({ start: colon, end: colon + 1, text: "," });
          edits.push({ start: conditional.end, end: conditional.end, text: ")" });
          usesWhen = true;
        }
        // html(…) の中の呼び出し(rows.map(…)、actions.x.with(…))に純粋の注釈を付ける。意味は変わらない。
        // 付けないと、バンドラはメソッドの呼び出しに副作用があり得るとみなし、行のマークアップを束に残す
        const marked = new Set<number>();
        walk(e.arguments, node => {
          if (node.type === "CallExpression" && !marked.has(node.start)) {
            marked.add(node.start);
            edits.push({ start: node.start, end: node.start, text: "/* @__PURE__ */ " });
          }
        });
      }
      if (e.type === "TaggedTemplateExpression" && e.tag.type === "Identifier" && e.tag.name === locals.get("css")) {
        edits.push({ start: e.start, end: e.end, text: (imported ? "/* @__PURE__ */ " : "") + desugarTagged(code, e) });
      }
    }
  }

  walk(program, node => {
    if (!isPageCall(node)) return;
    const name = allowedPages.get(node);
    if (!name) fail(`${relative}: Page(…) は最上位の const に直接代入します(export default Page(…) は可)`);
    const fn = node.arguments[0] as Node | undefined;
    if (!fn) fail(`${relative}: Page に定義関数がありません`);
    edits.push({ start: fn.start, end: fn.start, text: `${JSON.stringify(`${relative}#${name}`)}, ` });

    const param = fn.params?.[0] as Node | undefined;
    const pattern = param?.type === "ObjectPattern" ? param : param?.type === "AssignmentPattern" ? param.left : null;
    const locals = new Map<string, string>();
    for (const property of (pattern?.properties ?? []) as Node[]) {
      if (property.type === "Property" && property.key.type === "Identifier" && property.value.type === "Identifier") {
        locals.set(property.key.name, property.value.name);
      }
    }
    transformDefinition(fn, locals);
  });

  let usesRegister = false;
  if (isStanzaFile(file)) {
    const statements = program.body as Node[];
    const imports = new Map<string, string>();
    for (const statement of statements) {
      if (statement.type !== "ImportDeclaration" || statement.source.value !== "poetic/stanza" || statement.importKind === "type") continue;
      for (const specifier of statement.specifiers as Node[]) {
        if (specifier.type === "ImportSpecifier" && specifier.importKind !== "type") imports.set(specifier.imported.name, specifier.local.name);
      }
    }
    const html = imports.get("html");
    if (html) for (const statement of statements) {
      const fn = statement.type === "ExportNamedDeclaration" ? statement.declaration as Node | undefined : statement;
      if (fn?.type !== "FunctionDeclaration" || !fn.body || !/^[A-Z]/.test(fn.id?.name ?? "")) continue;
      const registersHtml = (fn.body.body as Node[]).some(line =>
        line.type === "ExpressionStatement" && line.expression.type === "CallExpression" && line.expression.callee.name === html);
      if (!registersHtml) continue;
      if (fn.params.length > 1 || fn.async || fn.generator) fail(`${relative}: 関数宣言のスタンザは同期関数にし、引数は props のみ受け取れます`);
      transformDefinition(fn, imports, true);
      const name = fn.id.name as string;
      edits.push({ start: statement.end, end: statement.end, text: `\n${REGISTER}(${JSON.stringify(`${relative}#${name}`)}, ${name}, ${fn.params.length === 1});` });
      usesRegister = true;
    }
  }

  // 同じ位置への挿入は、後に積んだものを内側にする(when( の内側に @__PURE__ の注釈が来るように)
  const order = new Map(edits.map((edit, i) => [edit, i]));
  edits.sort((a, b) => b.start - a.start || order.get(b)! - order.get(a)!);
  let out = code;
  for (const edit of edits) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  if (usesWhen) out = `import { when as ${WHEN}, choose as ${CHOOSE} } from "poetic/stanza/jsx-runtime";\n` + out;
  if (usesRegister) out = `import { registerStanza as ${REGISTER} } from "poetic/stanza/jsx-runtime";\n` + out;
  return out;
}

/**
 * css`a${x}b` を css({ raw: ["a", "b"] }, x) に書き下す。タグ付きテンプレートの呼び出しそのものなので、意味は変わらない
 * (タグは raw を読む。cooked の文字列は使わない)。
 * 書き下すのは、Rolldown が「定数でない補間を含むタグ付きテンプレート」を、純粋な関数(manualPureFunctions)の
 * 呼び出しとしても消さないため。普通の呼び出しなら、使われない css(…) は文字列ごと消え、補間の式だけが残る。
 * `` css(`…`) `` にはしない:CSS のエスケープ("\2014" など)はタグなしのテンプレートでは構文エラーになる。
 */
function desugarTagged(code: string, e: Node): string {
  const quasi = e.quasi as Node;
  const raw = (quasi.quasis as Node[]).map(q => JSON.stringify(q.value.raw as string));
  const values = (quasi.expressions as Node[]).map(x => code.slice(x.start, x.end));
  return `${e.tag.name}({ raw: [${raw.join(", ")}] }, ${values.join(", ")})`.replace(/, \)$/, ")");
}

const USE_TOOLS = ["useState", "useRef", "useEach", "useDerive"];
const REGISTER = "__stanzaRegister";

const isStanzaFile = (file: string) => /\.stanza\.[jt]sx$/.test(file);

function isPageCall(node: Node | null | undefined): node is Node {
  return node?.type === "CallExpression" && node.callee?.type === "Identifier" && node.callee.name === "Page";
}

const WHEN = "__stanzaWhen";
const CHOOSE = "__stanzaChoose";

/** `x.bind.y`、または比べた束縛 `x.bind.y.is(…)`、`x.bind.y.not()` */
const isBinding = (n: Node): boolean =>
  (n.type === "MemberExpression" && n.object?.type === "MemberExpression" && n.object.property?.name === "bind")
  || (n.type === "CallExpression" && n.callee?.type === "MemberExpression" && ["is", "not"].includes(n.callee.property?.name) && isBinding(n.callee.object));

const unwrap = (n: Node): Node => (n.type === "ParenthesizedExpression" ? unwrap(n.expression) : n);
const isMarkup = (n: Node): boolean => {
  const inner = unwrap(n);
  return inner.type === "JSXElement" || inner.type === "JSXFragment" || (inner.type === "Literal" && inner.value === null);
};

/**
 * html(…) の中の条件式を調べる。`束縛 && <X />` は実行中に出し入れするので、書き換える式として返す。
 * それ以外の形で束縛を条件に使っていたら(否定、比較、三項演算子、||)、束縛は値ではないのでエラーにする。
 */
function checkConditions(call: Node, relative: string, fail: (message: string) => never): { whens: Node[]; chooses: Node[] } {
  const whens: Node[] = [];
  const chooses: Node[] = [];
  walk(call, node => {
    if (node.type === "LogicalExpression" && node.operator === "&&" && isBinding(unwrap(node.left))) {
      if (unwrap(node.right).type !== "JSXElement") fail(`${relative}: 条件 && の右には、要素かスタンザを 1 つ書きます`);
      whens.push(node);
      return;
    }
    if (node.type === "ConditionalExpression" && isBinding(unwrap(node.test))) {
      if (!isMarkup(node.consequent) || !isMarkup(node.alternate)) fail(`${relative}: 束縛 ? A : B の A と B には、要素かスタンザを 1 つ(または null)書きます`);
      chooses.push(node);
      return;
    }
    const tests = node.type === "LogicalExpression" ? [node.left] : node.type === "ConditionalExpression" ? [node.test] : node.type === "UnaryExpression" || node.type === "BinaryExpression" ? [node] : [];
    for (const test of tests) {
      walk(test, n => {
        if (isBinding(n)) {
          fail(`${relative}: html の中で状態の束縛を式に使っています。束縛は値ではありません。比べるときは .is(値)、反転は .not() を使い、条件で出し入れするときは「束縛 && <X />」か「束縛 ? <A /> : <B />」と書きます`);
        }
      });
    }
  });
  return { whens, chooses };
}

function walk(node: unknown, visit: (node: Node) => void) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const child of node) walk(child, visit); return; }
  const n = node as Node;
  if (typeof n.type === "string") visit(n);
  for (const key in n) {
    if (key === "parent") continue;
    const value = n[key];
    if (value && typeof value === "object") walk(value, visit);
  }
}
