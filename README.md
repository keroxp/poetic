# Poetic

コーディングエージェントのために設計された、可読性とパフォーマンスの高い、Web標準フロントエンド。

UI の単位 **stanza** は、HTML・CSS・振る舞いを 1 つの TSX にまとめる。テンプレートはブラウザでスタンザごとに 1 回だけ作り、インスタンスはそれをクローンして、状態を `data-*` 属性と CSS 変数に書き込む。Vite のプラグインはなく、構文の書き換えもない。

```tsx
// counter.tsx
import { html, css, defineState, type Blueprint } from "poetic";

export const Counter = (): Blueprint => {
  const [state, actions] = defineState({ count: 0 }, {
    increment: st => ({ ...st, count: st.count + 1 }),
  });

  return {
    view: html(
      <div class="counter">
        <button type="button" onclick={actions.increment}>+1</button>
        <output>{state.bind.count}</output>
      </div>
    ),
    style: css`
      :scope { display: flex; gap: 8px; }
    `,
  };
};
```

```ts
// エントリーポイントのスクリプト
import { createRoot } from "poetic";
import { Counter } from "./counter.tsx";

createRoot().mount(Counter, document.body);
```

## 資料

| 資料 | 中身 |
|---|---|
| [RULES.md](RULES.md) | スタンザを書く人のための規則。書き方は、まずこれを読む |
| [GLOSSARY.md](GLOSSARY.md) | 用語集。日本語と英語の対応と意味 |
| [INSTALL.md](INSTALL.md) | 別のプロジェクトで使う(Vite と tsconfig の設定、React との同居) |
| [TESTING.md](TESTING.md) | このリポジトリのテスト(happy-dom のユーティリティ、実際のブラウザでのテスト) |
| [notes/design.md](notes/design.md) | 決まった設計とその理由 |
| [notes/bugs.md](notes/bugs.md) | 実害のあるバグと性能の問題 |
| [notes/concerns.md](notes/concerns.md) | 懸念と疑問 |
| [notes/glossary.md](notes/glossary.md) | 用語の整理の記録。使わない語と置き換え先、決めていないこと |

## 構成

| 場所 | 中身 |
|---|---|
| `src/` | ランタイム(`poetic`)、JSX のランタイム(`poetic/jsx-runtime`)、テンプレートの検査(`poetic/test`) |
| `examples/` | 例。`pnpm run serve` で一覧が開く |
| `browser-tests/` | 実際のブラウザで走らせるテスト |
| `bench/` | 性能の測定 |

## 対応ブラウザ

Chrome / Edge 120、Firefox 146、Safari 17.4 以降。内訳と既知の問題は [RULES.md](RULES.md#対応ブラウザ)。

## 開発

```bash
pnpm run serve
```

http://127.0.0.1:4310/ で例の一覧が開く。

| コマンド | すること |
|---|---|
| `pnpm run build` | `dist/` に静的な HTML・CSS・JS を出力する |
| `pnpm run typecheck` | 型検査 |
| `pnpm test` | ライブラリのテスト(Node と happy-dom) |
| `pnpm run test:browsers` | 手元の Chrome と Firefox でのテスト([TESTING.md](TESTING.md)) |
