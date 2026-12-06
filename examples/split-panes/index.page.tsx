import { page, html, css, Mount } from "poetic";
import { SplitPanes } from "./split-panes.stanza.tsx";

export default page(() => {
  return {
    view: html(
      <Mount target="body">
        <header class="sample-header">
          <h1>分割ペイン:分割の木を平らな一覧で描く</h1>
          <p>分割の木から、ペインと境界線を平らな一覧として描き、位置は data-* から CSS が決める。箱を作らないので、ペインの要素は動かない。<a href="/index.html">一覧へ</a></p>
        </header>
        <SplitPanes />
      </Mount>
    ),
    style: css`
      body { display: grid; grid-template-rows: auto 1fr; height: 100vh; }
    `,
  };
});
