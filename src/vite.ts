// stanza の Vite プラグイン。構文の書き換えはしない(JSX は TS / oxc の標準の変換で動く)。
// - ページ(index.page.tsx の export default page(…))から HTML を作る(開発サーバーでは要求のたびに、ビルドでは仮想の HTML を入口にする)
// - ページの CSS を、ページの隣の仮想の CSS ファイルとして読ませる
// - ブラウザの入口(boot(page))を作る

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type Plugin, type ViteDevServer } from "vite";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const ENTRY = "?stanza-entry";
const CSS = ".stanza.css";   // index.page.tsx.stanza.css → そのページの CSS
const PAGE_FILE = "index.page.tsx";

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
    const { renderPage } = await server.ssrLoadModule("poetic/render");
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
            { find: /^poetic\/jsx-runtime$/, replacement: path.join(SRC, "jsx-runtime.ts") },
            { find: /^poetic\/jsx-dev-runtime$/, replacement: path.join(SRC, "jsx-dev-runtime.ts") },
            { find: /^poetic\/runtime$/, replacement: path.join(SRC, "runtime.ts") },
            { find: /^poetic\/render$/, replacement: path.join(SRC, "render.ts") },
            { find: /^poetic$/, replacement: path.join(SRC, "index.ts") },
          ],
        },
        oxc: { jsx: { runtime: "automatic", importSource: "poetic" } },
      };
      if (env.command === "build" && options.pages?.length) {
        const base = path.resolve(_.root ?? process.cwd());
        config.build = {
          rolldownOptions: {
            input: Object.fromEntries(options.pages.map(p => [p, virtualHtml(path.resolve(base, p))])),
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
        return `import page from ${JSON.stringify(file)};\nimport { boot } from "poetic/runtime";\nboot(page);\n`;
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
  };
}
