/// <reference types="vite/client" />

/**
 * 開発時か。DEV を読むのはここだけ(runtime/watch.ts の DOM 変更検査、runtime/update.ts の再描画の数え上げ、runtime/install.ts の @property の確認)。
 * Vite では import.meta.env.DEV に静的に置き換わり、本番のバンドルでは false に畳まれて DOM 変更検査のコードごと消える。
 * Vite を通さない実行(node --test)では import.meta.env がないので、globalThis.__POETIC_DEV__ が true のときだけ開発時にする
 * (この値はこのモジュールを読む前に決めておく。テストの基盤 src/testing/dom.ts が決める)。
 */
export const DEV: boolean = import.meta.env ? import.meta.env.DEV : (globalThis as { __POETIC_DEV__?: boolean }).__POETIC_DEV__ === true;
