# このリポジトリのテスト

Poetic 自体を直す人のための手順。スタンザを書く人の確かめ方は [RULES.md](RULES.md) の 11 章。

```bash
pnpm run typecheck
pnpm test                 # Node の --test と happy-dom
pnpm run test:browsers    # 手元の Chrome と Firefox
```

モジュールとテストの対応(`X.ts` に `X.test.ts`、由来のある `X.<由来>.test.ts`、`modules.test.ts` の表)は [notes/design.md](notes/design.md) の 14 章。

## DOM の要るテスト

- `mount` / `createRoot` を使うテストは、[src/testing/dom.ts](src/testing/dom.ts)(happy-dom。配布物には入らない)を**最初に import** して書く。これが DOM と開発時の DOM 変更検査(`DEV`、[src/env.ts](src/env.ts))を用意する。順序の決まりと手本は [src/testing/harness.test.ts](src/testing/harness.test.ts)。
- 作った `mount` / `createRoot` の戻り値は `track(…)` に渡す。`afterEach` で止めて、`<body>` を空にする(`createRoot` は文書に 1 つなので、止め忘れると次のテストが落ちる)。
- スタンザを単体で配置するテストは、[src/testing/mount.ts](src/testing/mount.ts) の `mount` を使う。必要に応じてテスト用ルートが作られる。
- テストユーティリティは `host()`、`click` / `fire` / `input`、`flush()`、`deferred()`、`live()`、`captureErrors()`、`assertDev()`。使い方は dom.ts の冒頭に書いてある。

## 実際のブラウザでのテスト

happy-dom で再現しない振る舞いは、実際のブラウザで確かめる。CSS の適用(`@scope`、`@layer`、入れ子、`@property` の登録と継承)、行を動かしたときのフォーカス、バブリングしないイベントの委譲などが対象。Vitest のブラウザモードで、手元の Chrome と Firefox を webdriverio で操る(エントリーポイントは [browser-tests/run.ts](browser-tests/run.ts)、設定は [browser-tests/vitest.config.ts](browser-tests/vitest.config.ts))。

### 書き方

- `browser-tests/*.browser.tsx` に Vitest の `test` と `expect` で書く(手本は [browser-tests/stanza.browser.tsx](browser-tests/stanza.browser.tsx))。`*.test.*` にすると `node --test` が拾う。
- 開発時(`DEV`)で走る。
- `createRoot` はファイルに 1 つ(ファイルごとに別のページになる)。

### 走らせ方

- `--project=firefox` で選ぶ。`--browser.headless=false` で画面に出す(調べるとき)。
- `vitest` を直接走らせると止まる(片付ける役がいないため)。必ず `pnpm run test:browsers` から走らせる。
- Safari は走らせない。別のプロファイルで起動する手段がなく、普段のデータに触れるため。

### 起動と片付け

- ブラウザは、この実行だけのフォルダに作るプロファイルで、別のインスタンスとして headless で起動する(ウインドウを出さず、前面も取らない)。普段のプロファイルには触れない。終わったら、途中で止めても、ブラウザとドライバーを止めてフォルダを消す。
- ドライバー(chromedriver、geckodriver)は、初回にインターネットから一時フォルダへ落ち、次からはそれを使う。geckodriver は手元(127.0.0.1)にだけ開く。
- Chrome は、ユーザーの一時フォルダに空のフォルダ(`com.google.Chrome.chrome_chrome_url_fetcher_.*`)を 1 回に 1 つ残す。途中で止めると、chromedriver と Firefox の空のフォルダや 0 バイトのファイルも残る。普段のブラウザも同じ名前を使うので、名前では消さない。
