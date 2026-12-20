// JSX の属性とイベントの型だけの検査(tsc で確かめる。node --test は .tsx を読まないので実行しない)。
// 通ってはいけない書き方に @ts-expect-error を付ける。型の穴を戻すと「未使用」になって tsc が落ちる。
import { Island, defineRef, createContext, createRoot, createStore, defineContext, html, css, watch, type StanzaDefinition, type Props, defineState, defineEach, defineInitial, createCommand, defineCommand, defineHandler } from "./index.ts";

export const Checked = (): StanzaDefinition => {
  const [state, actions] = defineState({ n: 0, on: false }, { go: st => st });
  return {
    view: html(
      <div class="a" id="x" title="t" tabindex={0} hidden={state.bind.on} data-x="1" aria-label="ラベル" role="group">
        {/* HTML の名前のまま書ける。data-* と aria-* は照合されない */}
        <a href="/x" target="_blank" rel="noopener">リンク</a>
        <label for="x">名前</label>
        <input type="text" name="q" readonly required maxlength={10} placeholder="検索" value="初めの値" />
        <button type="button" disabled={state.bind.on} onclick={actions.go} ondblclick={actions.go} onkeydown={actions.go}>押す</button>
        <form action="/s" method="post" novalidate onsubmit={actions.go}>
          <select name="s" multiple><option value="1" selected>1</option></select>
          <textarea rows={3} cols={20} wrap="soft" />
        </form>
        <td colspan={2} />
        <svg viewBox="0 0 10 10"><path d="M0 0" stroke-width="1" onclick={actions.go} /></svg>
        <x-custom anything="ok" />

        {/* @ts-expect-error 書き間違い(class) */}
        <p clas="a" />
        {/* @ts-expect-error 要素に合わない属性(div に href はない) */}
        <div href="/x" />
        {/* @ts-expect-error フォーカスの移動は connect で行う */}
        <input focus={state.bind.on} />
        {/* @ts-expect-error React の名前(readonly と書く) */}
        <input readOnly />
        {/* @ts-expect-error React の名前(tabindex と書く) */}
        <p tabIndex={0} />
        {/* @ts-expect-error React の名前(class と書く) */}
        <p className="a" />
        {/* @ts-expect-error React の名前(for と書く) */}
        <label htmlFor="x" />
        {/* @ts-expect-error イベント名の書き間違い */}
        <button onClik={actions.go} />
        {/* @ts-expect-error React のイベント名(ondblclick と書く) */}
        <button onDoubleClick={actions.go} />
        {/* @ts-expect-error 1 つのイベントに書き方は 1 つ(onkeydown と書く) */}
        <input onKeydown={actions.go} />
        {/* @ts-expect-error 文字列は書けない(onclick="…" は文字列を実行する属性になる) */}
        <button onclick="alert(1)" />
        {/* @ts-expect-error React のイベント名(onclick と書く) */}
        <button onClick={actions.go} />
        {/* @ts-expect-error SVG でも React のイベント名は書けない */}
        <svg onClick={actions.go} />
        {/* @ts-expect-error SVG でも文字列は書けない */}
        <svg onclick="alert(1)" />
        {/* @ts-expect-error style は書けない */}
        <p style="color: red" />
        {/* @ts-expect-error key は書けない */}
        <p key="a" />
        {/* @ts-expect-error 知らないタグでも React の名前は書けない */}
        <x-custom className="a" />
      </div>
    ),
  };
};

// 束縛の present(…):関数の引数は型から null / undefined を外した束縛
type Doc = { id: string; title: string };
const DocView = (props: Props<{ doc: Doc }>): StanzaDefinition => {
  return { view: html(<h2>{props.bind.doc.bind.title}</h2>) };
};

export const Narrowed = (): StanzaDefinition => {
  const [state] = defineState({ doc: null as Doc | null, maybe: undefined as Doc | undefined }, {});
  return {
    view: html(
      <div>
        {state.bind.doc.present(doc => <DocView doc={doc} />)}
        {state.bind.maybe.present(doc => <p title={doc.bind.title} />)}
        {/* @ts-expect-error null を外していない束縛は、Doc を受け取る子に渡せない */}
        <DocView doc={state.bind.doc} />
        {/* @ts-expect-error 関数の外の束縛は null のまま */}
        {state.bind.doc.present(() => <DocView doc={state.bind.doc} />)}
      </div>
    ),
  };
};

// 命令:引数のない命令の send はそのまま書け、引数のある命令は .with(…) が要る。型の合わない束縛は渡せない
const pinged = createCommand("pinged");
const moved = createCommand<number>("moved");
export const Commands = (): StanzaDefinition => {
  const [state] = defineState({ n: 0, label: "x" }, {});
  const ping = defineCommand(pinged);
  const move = defineCommand(moved);
  return {
    view: html(
      <div>
        <button onclick={ping.send}>ping</button>
        <button onclick={move.send.with(state.bind.n)}>move</button>
        {/* @ts-expect-error 引数のある命令に .with がない */}
        <button onclick={move.send}>move</button>
        {/* @ts-expect-error 型の合わない束縛(number の命令に string) */}
        <button onclick={move.send.with(state.bind.label)}>move</button>
      </div>
    ),
  };
};

// style:css`…` と css.island`…` を 1 つか配列で。素の文字列は渡せない
export const Styled = (): StanzaDefinition => {
  return { view: html(<div></div>), style: [css`:scope { margin: 0; }`, css.island`.cm-line { color: red; }`] };
};
export const IslandOnly = (): StanzaDefinition => {
  return { view: html(<div></div>), style: css.island`.cm-line { color: red; }` };
};
export const RawString = (): StanzaDefinition => {
  // @ts-expect-error 素の文字列は css`…` で包む
  return { view: html(<div></div>), style: [css`a {}`, "b {}"] };
};

// イベントの扱い:.on は定義関数の中で変種を作る。.with と順を問わず組める。知らない欄は書けない
export const Handled = (): StanzaDefinition => {
  const [state, actions] = defineState({ id: "a" }, { save: st => st, pick: (st, _id: string) => st });
  const submit = actions.save.on({ prevent: true });
  const pick = actions.pick.on({ bubble: true });
  return {
    view: html(
      <div>
        <form onsubmit={submit}></form>
        <li onclick={pick.with(state.bind.id)}></li>
        <li onclick={actions.pick.with(state.bind.id).on({ prevent: true, bubble: true })}></li>
        {/* @ts-expect-error 知らない欄(stop はない) */}
        <form onsubmit={actions.save.on({ stop: true })}></form>
        {/* @ts-expect-error 引数のある操作は .on の後も .with が要る */}
        <li onclick={pick}></li>
      </div>
    ),
  };
};

// 同じスタンザを JSX と mount の両方に渡せる。
const App = (): StanzaDefinition => {
  return { view: html(<div><Checked /></div>) };
};

const Text = (props: Props<{ text: string }>): StanzaDefinition => ({
  view: html(<p>{props.bind.text}</p>),
});
const Count = (props: Props<{ count: number }>): StanzaDefinition => ({
  view: html(<p>{props.bind.count}</p>),
});

void (() => {
  const root = createRoot();
  root.mount(Checked, document.body);
  void <App />;
  root.mount(App, document.body);
  // @ts-expect-error createRoot は設定を受け取る
  createRoot(App);
  // @ts-expect-error JSX の置き場所では doc が必須
  void <DocView />;

  const Selected = Math.random() < 0.5 ? Text : Count;
  void <Selected text="a" count={1} />;
  root.mount(Selected, document.body, { props: { text: "a", count: 1 } });
  // @ts-expect-error Count が選ばれる場合にも count が必要
  void <Selected text="a" />;
  // @ts-expect-error Text が選ばれる場合にも text が必要
  root.mount(Selected, document.body, { props: { count: 1 } });
});

// ---- フォームの値は defineInitial の初期値も束縛(差分プロパティ同期)も書ける。option.selected は初期値か定数だけ ----
export const FormInitials = (props: Props<{ title: string; done: boolean; n: number; fit: "cover" | "contain" }>): StanzaDefinition => {
  const [state] = defineState({ on: false, items: [{ id: "a", text: "x" }] }, {});
  const title = defineInitial(props, p => p.title);
  const done = defineInitial(props, p => p.done);
  const fromState = defineInitial(state, st => st.on);
  const rows = defineEach(state, st => st.items, item => item.id);
  const rowText = defineInitial(rows, item => item.text);
  return {
    view: html(
      <form>
        <input value={title} />
        <input type="checkbox" checked={done} />
        <input type="checkbox" checked={fromState} />
        <input value="定数" />
        <input type="checkbox" checked />
        <select><option selected={done}>a</option></select>
        <textarea>{title}</textarea>
        <textarea>定数</textarea>
        <input value={props.bind.title} />
        <input type="checkbox" checked={props.bind.done} />
        <select value={props.bind.fit}><option value="cover">c</option><option value="contain">i</option></select>
        <textarea>{props.bind.title}</textarea>
        <textarea value={props.bind.title} />
        {/* @ts-expect-error option の selected は束縛できない */}
        <select><option selected={props.bind.done}>a</option></select>
        {/* @ts-expect-error select の value に定数は書けない */}
        <select value="cover"><option value="cover">c</option></select>
        {/* @ts-expect-error checked に文字列の初期値は書けない */}
        <input type="checkbox" checked={title} />
        {/* @ts-expect-error 初期値はほかの属性には書けない */}
        <div title={title} />
        <ul>{rows.map(() => <li><input value={rowText} /></li>)}</ul>
        {/* option の value や meter の value は初期値ではないので、今までどおり束縛できる */}
        <select><option value={props.bind.title}>a</option></select>
        <meter value={props.bind.n} />
      </form>
    ),
  };
};

// ---- watch、defineContext、Binding.map / when ----
const sampleCtx = createContext<{ open(id: string): void; reset(): void; label: string }>("sample");
const primitiveCtx = createContext<string>("locale", { default: "ja" });
const sampleStore = createStore({ initial: { tab: "a", n: 1 }, actions: {} });
export const ImprovementsCheck = (props: Props<{ id: string; active: boolean; ratio: number }>): StanzaDefinition => {
  const ctx = defineContext(sampleCtx);
  const locale = defineContext(primitiveCtx);
  // @ts-expect-error プリミティブ型の context はプロトタイプメソッドを ActionRef として露出しない
  void locale.trim;
  const ratioText = props.bind.ratio.map(r => Math.round(r * 100));
  const emptyCheck = props.bind.active.when("", null);
  const trueCheck = props.bind.active.when("true");
  const label = props.bind.active.when("on", "off");
  // @ts-expect-error when は boolean の束縛にだけ付けられる
  void props.bind.ratio.when("a", "b");
  return {
    view: html(
      <div data-active={emptyCheck} data-on={trueCheck} aria-label={label} data-ratio={ratioText}>
        <button type="button" onclick={ctx.open.with(props.bind.id)}>open</button>
        <button type="button" onclick={ctx.reset}>reset</button>
        {/* @ts-expect-error 引数の要る context 関数は .with なしで onclick に書けない */}
        <button type="button" onclick={ctx.open}>bad</button>
      </div>
    ),
    connect: ({ use, signal }) => {
      const value: string = use(ctx).label;
      void value;
      watch(sampleStore, s => s.tab, (next, prev) => {
        const p: string = prev;
        void next; void p;
      }, { signal });
      watch(sampleStore, s => s.tab, (next, prev) => {
        // @ts-expect-error immediate: true では prev は undefined になりうる
        const p: string = prev;
        void next; void p;
      }, { signal, immediate: true });
    },
  };
};

export const OptionalAttrs = (props: Props<{ doc: { id: string; min?: number } | null; title: string | null }>): StanzaDefinition => ({
  view: html(
    <div>
      <input id={props.bind.doc.bind.id} min={props.bind.doc.bind.min} title={props.bind.title} />
      {/* @ts-expect-error null を含んでもオブジェクト全体は属性に書けない */}
      <input title={props.bind.doc} />
    </div>
  ),
});

export const TypedHandlers = (props: Props<{ open(pin: boolean): void }>): StanzaDefinition => {
  const open = defineHandler<MouseEvent>(({ use }, event) => use(props).open(event.detail >= 2));
  const key = defineHandler((_, event: KeyboardEvent) => event.isComposing);
  const drag = defineHandler<DragEvent>((_, event) => event.dataTransfer?.getData("text/plain"));
  const input = defineHandler<InputEvent>((_, event) => event.inputType);
  const anyEvent = defineHandler((_, event) => event.preventDefault());
  return {
    view: html(
      <div ondragover={anyEvent} ondrop={drag} onkeydown={key}>
        <button onclick={open} oncontextmenu={open.on({ prevent: true })} />
        <svg onclick={open} />
        <input oninput={input} />
        {/* @ts-expect-error KeyboardEvent は click を受けられない */}
        <button onclick={key} />
        {/* @ts-expect-error .on を付けてもイベントの型は変わらない */}
        <button onkeydown={open.on({ bubble: true })} />
        {/* @ts-expect-error SVG でもイベントの種類を照合する */}
        <svg onclick={drag} />
        {/* @ts-expect-error ハンドラは通常の属性に書けない */}
        <p title={open} />
        {/* @ts-expect-error 無名関数を直接 JSX に置かない */}
        <button onclick={() => {}} />
      </div>
    ),
  };
};

// Island:イベント属性(on で始まる名前)は、文字列でも操作でも書けない
export const IslandEvents = (): StanzaDefinition => {
  const [, actions] = defineState({}, { go: st => st });
  const body = defineRef(Island);
  return {
    view: html(
      <div>
        <Island ref={body} class="ok" />
        {/* @ts-expect-error Island に onclick="…" は書けない(文字列がそのまま実行される) */}
        <Island ref={body} onclick="alert(1)" />
        {/* @ts-expect-error Island に操作も書けない */}
        <Island ref={body} onclick={actions.go} />
        {/* @ts-expect-error React の名前も同じ */}
        <Island ref={body} onClick={actions.go} />
      </div>
    ),
  };
};
