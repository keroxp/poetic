# 別のプロジェクトで使う

npm には公開していないので、GitHub から入れる。コミットを固定して入れる。

```bash
pnpm add github:keroxp/poetic#<コミットの SHA>
```

## 必要なもの

- **Vite 8 以上**(Vitest は Vite 8 の上で動くもの)。パッケージは TypeScript のソースのまま(`exports` は `src/*.ts` を指す)なので、.ts を変換するバンドラで使う。Vite のプラグインはない。
- **TypeScript の `strict`。**型検査では Poetic のソースも利用側の設定で検査され、`strict` を前提に書いてある。

## tsconfig

設定は `compilerOptions` の次の 4 つだけ。Vite 8 は JSX を変換するときに tsconfig の `jsxImportSource` を読む。

```jsonc
"moduleResolution": "bundler",
"allowImportingTsExtensions": true,
"jsx": "react-jsx",
"jsxImportSource": "poetic"
```

## React などの TSX と同居する

ファイルごとに切り替える。tsconfig の `jsxImportSource` は既存のもの(`"react"` など)のまま残し、スタンザの `.tsx` の先頭に次の 1 行を書く。

```tsx
/** @jsxImportSource poetic */
```

TypeScript の型検査も Vite 8 の変換も、ファイルの先頭のこの指定を tsconfig より優先する。逆に、tsconfig を `"poetic"` にして、React のファイルの側に指定を書いてもよい。指定を書き忘れたファイルは tsconfig の側の型で検査されるので、`class` などの書き方が型エラーになって気づける。

## 落とし穴

- **Vite 7 以前では動かない。**JSX を esbuild で変換し、ビルドは通るが、ブラウザで `React is not defined` になって画面が真っ白になる。先に止める仕組みはなく、`peerDependencies` の `vite: ">=8"` が警告するだけ。
- **`.tsx` は Node の `--test` では読めない**(JSX を変換しない)。Node で動かすテストが import するのは `.ts`(`.model.ts` など)にし、スタンザの `.tsx` と分ける。

スタンザの書き方と確かめ方は [RULES.md](RULES.md)(テストは 11 章)。
