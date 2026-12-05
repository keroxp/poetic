import { Stanza, type StanzaTools } from "poetic/stanza";
import { editorChannel } from "./editor.channel.ts";
import * as model from "./tabs-model.ts";

// ---- タブの中身(種類ごとのスタンザ) ----

interface DocNeeds {
  id: string;
  text: string;
  chars: number;
  setText: (change: { id: string; text: string }) => void;
}

/** 文書。本文は親の項目から束縛で受け取り(props)、確定したら親に返す。入力中の値はブラウザが持つ */
export const DocView = Stanza(({ props, useRef, html, css, connect }: StanzaTools<DocNeeds>) => {
  const area = useRef("textarea");

  html(
    <div class="doc">
      <textarea ref={area} aria-label="本文">{props.bind.text}</textarea>
      <p class="meta"><span>{props.bind.chars}</span> 文字(確定した本文)</p>
    </div>
  );

  css`
    textarea { width: 100%; min-height: 160px; font: inherit; font-size: ${editorChannel.var("fontSize")}; padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--paper); color: inherit; }
    .meta { color: var(--muted); font-size: 12px; margin: 4px 0 0; }
  `;

  connect(({ use, signal }) => {
    const field = use(area);
    const save = () => {
      const d = use(props);
      if (field.value !== d.text) d.setText({ id: d.id, text: field.value });
    };
    field.addEventListener("change", save, { signal });
  });
});

interface ImageNeeds {
  src: string;
  title: string;
}

/** 画像。拡大はインスタンスごとの状態。z キーで拡大を切り替える(見えていないタブでは active で止める) */
export const ImageView = Stanza(({ props, useState, html, css, connect }: StanzaTools<ImageNeeds>) => {
  const [state, actions] = useState({ zoomed: false, toggles: 0 }, {
    toggle: s => ({ zoomed: !s.zoomed, toggles: s.toggles + 1 }),
  });

  html(
    <figure class="image" data-zoomed={state.bind.zoomed}>
      <img src={props.bind.src} alt={props.bind.title} />
      <figcaption>
        <button type="button" onClick={actions.toggle}>拡大 / 縮小(z)</button>
        <span class="count">切り替えた回数: <b>{state.bind.toggles}</b></span>
      </figcaption>
    </figure>
  );

  css`
    :scope { margin: 0; }
    img { display: block; width: 240px; border-radius: 6px; transition: width 150ms; }
    :scope[data-zoomed="true"] img { width: 100%; }
    figcaption { display: flex; gap: 12px; align-items: center; margin-top: 8px; }
    .count { color: var(--muted); font-size: 12px; }
  `;

  connect(({ use, signal }) => {
    const live = use(actions);
    window.addEventListener("keydown", event => {
      if (event.key === "z" && !(event.target instanceof HTMLTextAreaElement)) live.toggle();
    }, { signal });
  });
});

interface SettingsNeeds {
  fontSize: number;
  fontUp: () => void;
  fontDown: () => void;
}

/** 設定。値は親の状態にあり、束縛で受け取って表示し、親のアクションで変える */
export const SettingsView = Stanza(({ props, html, css }: StanzaTools<SettingsNeeds>) => {

  html(
    <div class="settings">
      <p>文字の大きさ: <b>{props.bind.fontSize}</b>px</p>
      <button type="button" onClick={props.fontDown}>小さく</button>
      <button type="button" onClick={props.fontUp}>大きく</button>
    </div>
  );

  css`
    :scope { display: flex; gap: 8px; align-items: center; }
    p { margin: 0 8px 0 0; }
  `;
});

// ---- タブの行 ----

interface BodyProps extends Omit<model.TabView, "active"> {
  selected: boolean;
  fontSize: number;
  setText: (change: { id: string; text: string }) => void;
  fontUp: () => void;
  fontDown: () => void;
}

/** タブ 1 つの中身。項目の kind で、置くスタンザを選ぶ(項目が変われば、同じ行のまま入れ替わる) */
export const TabBody = Stanza(({ props, html, css }: StanzaTools<BodyProps>) => {
  html(
    <section class="body" role="tabpanel" hidden={props.bind.selected.not()}>
      {props.bind.kind.is("doc") && <DocView id={props.bind.id} text={props.bind.text} chars={props.bind.chars} setText={props.setText} />}
      {props.bind.kind.is("image")
        ? <ImageView active={props.bind.selected} src={props.bind.src} title={props.bind.title} />
        : null}
      {props.bind.kind.is("settings") && <SettingsView fontSize={props.bind.fontSize} fontUp={props.fontUp} fontDown={props.fontDown} />}
    </section>
  );

  css`
    :scope { padding: 12px; }
  `;
});

// ---- 全体 ----

export const Workspace = Stanza(({ useState, useDerive, useEach, write, html, css }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const strip = useEach(state, model.tabs, tab => tab.id);
  const bodies = useEach(state, model.tabs, tab => tab.id);

  write(editorChannel, state, st => ({ fontSize: st.fontSize }));

  html(
    <div class="workspace">
      <div class="toolbar">
        <button type="button" onClick={actions.addDoc}>文書を開く</button>
        <button type="button" onClick={actions.addImage}>画像を開く</button>
        <button type="button" onClick={actions.openSettings}>設定</button>
        <button type="button" onClick={actions.toggleKind} disabled={view.bind.cannotToggle}>文書 ⇄ 画像</button>
        <span class="count"><span>{view.bind.count}</span> 個</span>
      </div>
      <ul class="strip" role="tablist">
        {strip.map(row => (
          <li data-kind={row.bind.kind} aria-selected={row.bind.active}>
            <button type="button" role="tab" class="title" onClick={actions.select.with(row.bind.id)}>{row.bind.title}</button>
            <button type="button" class="close" aria-label="閉じる" onClick={actions.close.with(row.bind.id)}>×</button>
          </li>
        ))}
      </ul>
      <div class="bodies">
        {bodies.map(row => (
          <TabBody
            id={row.bind.id}
            kind={row.bind.kind}
            title={row.bind.title}
            text={row.bind.text}
            src={row.bind.src}
            chars={row.bind.chars}
            selected={row.bind.active}
            fontSize={state.bind.fontSize}
            setText={actions.setText}
            fontUp={actions.fontUp}
            fontDown={actions.fontDown}
          />
        ))}
      </div>
      {view.bind.empty && <p class="empty">タブがありません</p>}
    </div>
  );

  css`
    .toolbar { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
    .count { color: var(--muted); font-size: 13px; margin-left: auto; }
    .strip { display: flex; gap: 2px; list-style: none; margin: 0; padding: 0; border-bottom: 1px solid var(--border); }
    .strip li { display: flex; align-items: center; border: 1px solid var(--border); border-bottom: 0; border-radius: 6px 6px 0 0; background: var(--surface); }
    .strip li[aria-selected="true"] { background: var(--paper); }
    .strip li[data-kind="doc"] .title::before { content: "📝 "; }
    .strip li[data-kind="image"] .title::before { content: "🖼 "; }
    .strip li[data-kind="settings"] .title::before { content: "⚙️ "; }
    .strip button { border: 0; background: none; padding: 4px 8px; }
    .bodies { border: 1px solid var(--border); border-top: 0; min-height: 200px; }
    .empty { color: var(--muted); }
  `;
});
