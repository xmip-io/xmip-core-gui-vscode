// The designer (ADR-0064, amendment 2026-10-03): a custom editor over the
// cluster's one cluster.xmip, one canvas for every artifact. The
// webview draws what xmip-lsp answers and forwards what the developer does;
// the server asks the runtime's library, and xmip-core-configure says what
// the file means and how an edit changes the text. This file only carries
// messages between the two and applies the text edit the server returns, so
// the text editor and the designer are two views of one document and stay
// in step both ways.

import { isAbsolute } from "node:path";
import * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { applied, asked, filtered, type FromFilter, refuse, request } from "./asking.js";
import { dockBar, type Docked } from "./docked.js";
import { Drawing, drawingBody, type FromDrawing, scaleBar } from "./drawing.js";
import { begun, chosen, found, type Opened } from "./inplace.js";
import { liveCheck } from "./liveCheck.js";
import type { Page } from "./page.js";
import { opened } from "./panel.js";
import { Places } from "./places.js";
import { edit, gesture, ports, publish, views } from "./requests.js";
import { Steps } from "./steps.js";
import { Session } from "./verification.js";

/** The custom editor's view type, as package.json contributes it. */
export const viewType = "xmip.clusterDesigner";

/** What the webview sends. */
type FromView =
  | { readonly type: "ready" | "show"; readonly shown: string }
  | { readonly type: "verify"; readonly version: number; readonly id: number }
  | FromDrawing
  | { readonly type: "open"; readonly of: Opened }
  | { readonly type: "begin" | "choose"; readonly of: Opened; readonly version: number }
  | { readonly type: "leave" }
  | { readonly type: "text"; readonly line?: number }
  | { readonly type: "publish"; readonly version: number }
  | { readonly type: "edit"; readonly edit: unknown; readonly version: number }
  | { readonly type: "gesture"; readonly gesture: unknown; readonly version: number }
  | { readonly type: "paste"; readonly at: unknown; readonly version: number }
  | FromFilter;

/** The cluster designer's page: its bar, its status line, its canvas and its problems. */
const clusterPage: Page = {
  script: "designer.js",
  styles: ["out/webview/xmip.css", "media/process.css", "media/designer.css"],
  title: "Xmip cluster designer",
  body: `<header id="bar">
  <h1 id="title">Xmip cluster</h1>
  <nav id="path" aria-label="Where you are">
    <button type="button" class="act" id="leave" title="Back to the design (Escape)"></button>
    <span aria-hidden="true">›</span> <strong id="inside"></strong>
  </nav>
  <button type="button" class="act" id="compile"
    title="Compile the drawing into its Work Process unit">Compile</button>
  ${scaleBar}
  <div class="view-scale" id="ways" role="group" aria-label="What the canvas shows">
    <button type="button" class="act" id="show-design"
      title="The design: what is received, worked on and sent">Design</button>
    <button type="button" class="act" id="show-nodes"
      title="The nodes, and what runs on each">Nodes</button>
  </div>
  <button type="button" class="act" id="arrange" title="Arrange every part (A)">Arrange</button>
  <button type="button" class="act" id="line"
    title="Draw a line from the selected part (L)">Line</button>
  <input id="seek" type="search" placeholder="Find in the design" aria-label="Find in the design"
    title="Find a part by its name, kind or transport (Ctrl+F). Enter goes to the next">
  <output id="sought" class="hint" aria-live="polite"></output>
  <select id="settings" class="act" aria-label="Settings"></select>
  <button type="button" class="act" id="text">Open text beside</button>
  <button type="button" class="act" id="publish">Publish</button>
  ${dockBar}
</header>
<p id="said" role="status"></p>
<main class="topology-layout">
  <section id="board" class="topology-canvas" aria-label="Cluster canvas">
    <div id="viewport" class="topology-viewport" tabindex="-1"></div>
    <details class="topology-legend">
      <summary title="Explain the lines and marks of the canvas">Legend</summary>
      <div class="topology-legend-items">
        <span class="legend-flow"><i></i> The way a Message goes</span>
        <span class="legend-subscription"><i></i> Subscription</span>
        <span class="legend-uses"><i></i> Uses, shown for what is selected</span>
        <span class="legend-unresolved"><i></i> Something still open</span>
        <span class="legend-wrong"><i></i> A problem that keeps it from being published</span>
      </div>
    </details>
  </section>
</main>
${drawingBody}
<section id="undrawn">
  <p>This Work Process has no drawing beside the design yet.</p>
  <button type="button" class="act" id="begin">Draw it</button>
  <button type="button" class="act" id="choose">Choose a drawing…</button>
</section>
<section id="issues" aria-label="Problems" aria-live="polite"></section>`,
};

/** One design open on one panel. */
interface Desk {
  readonly document: vscode.TextDocument;
  readonly panel: vscode.WebviewPanel;
  readonly session: Session;
  readonly places: Places;
  readonly steps: Steps;
  /** The Work Process opened in place, where one is. */
  drawing: Drawing | undefined;
  /** Its part on the canvas, whose ports are shown beside its drawing. */
  inside: string | undefined;
  /** What the canvas shows: the design, or what runs where. */
  shown: string;
  /** What is being done, so that one gesture is whole before the next. */
  doing: Promise<void>;
}

export class ClusterDesigner implements vscode.CustomTextEditorProvider {
  readonly #extension: vscode.Uri;
  readonly #client: () => LanguageClient | undefined;

  readonly #docked: Docked;

  constructor(
    extension: vscode.Uri,
    client: () => LanguageClient | undefined,
    docked: Docked,
  ) {
    this.#extension = extension;
    this.#client = client;
    this.#docked = docked;
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const webview = panel.webview;

    const session = new Session(() => vscode.workspace.isTrusted, liveCheck(this.#client));
    const places = new Places(document.uri);
    const desk: Desk = {
      document,
      panel,
      session,
      places,
      steps: new Steps(document),
      drawing: undefined,
      inside: undefined,
      shown: "design",
      doing: Promise.resolve(),
    };
    panel.onDidDispose(() => {
      session.clear();
    });
    opened(this.#extension, document, panel, clusterPage, this.#docked, {
      drawn: async (reason) => {
        await desk.steps.changed(reason);
        session.clear();
        await webview.postMessage({ type: "invalidate" });
        await this.#views(desk);
      },
      beside: async (uri) => {
        if (desk.drawing?.is(uri) === true) await desk.drawing.drawn();
      },
      received: (message: FromView) => this.#received(desk, message),
    });
  }

  /** One message from the webview, answered by the server. */
  async #received(desk: Desk, message: FromView): Promise<void> {
    const { document, session } = desk;
    const webview = desk.panel.webview;
    switch (message.type) {
      case "ready":
      case "show":
        desk.shown = message.shown;
        return this.#views(desk);
      case "verify":
        return session.verify(document, webview, message.version, message.id);
      case "open":
        return this.#next(desk, async () => {
          const at = await found(document.uri, message.of, this.#client());
          await this.#open(desk, message.of, at);
        });
      case "begin":
      case "choose": {
        const { type, of, version } = message;
        return this.#next(desk, () => this.#draw(desk, type, of, version));
      }
      case "leave":
        desk.drawing = desk.inside = undefined;
        return;
      case "process":
      case "compile": {
        const { drawing } = desk;
        if (drawing !== undefined) await this.#next(desk, () => drawing.received(message));
        return;
      }
      case "text": {
        const line = message.line;
        const selection = line !== undefined && Number.isInteger(line)
            && line >= 0 && line < document.lineCount
          ? document.lineAt(line).range
          : undefined;
        await vscode.window.showTextDocument(document, {
          viewColumn: vscode.ViewColumn.Beside,
          ...(selection === undefined ? {} : { selection }),
        });
        return;
      }
      case "edit":
        if (await this.#stale(desk, message.version)) return;
        return this.#edit(document, webview, message.edit);
      case "publish":
        return this.#next(desk, () => this.#publish(desk, message.version));
      case "gesture":
        return this.#next(desk, () => this.#gesture(desk, message.gesture, message.version));
      case "paste":
        return this.#next(desk, async () => {
          const clip = await vscode.env.clipboard.readText();
          await this.#gesture(desk, { paste: { clip, at: message.at } }, message.version);
        });
      case "filterText":
      case "filterStructure":
        return filtered(this.#client(), webview, message);
      default:
        return message satisfies never;
    }
  }

  /** The Work Process `one` shown in place, as `at` draws it; none is said so. */
  async #open(desk: Desk, one: Opened, at: vscode.Uri | undefined): Promise<void> {
    const webview = desk.panel.webview;
    desk.drawing = at === undefined
      ? undefined
      : new Drawing(at, webview, this.#client, desk.steps);
    const file = at === undefined ? {} : { file: vscode.workspace.asRelativePath(at, false) };
    await webview.postMessage({ type: "opened", id: one.id, ...file });
    desk.inside = at === undefined ? undefined : one.id;
    await desk.drawing?.drawn();
    await this.#ports(desk);
  }

  /** The ports of the Work Process opened in place, as the design has them now. */
  async #ports(desk: Desk): Promise<void> {
    const { document, inside } = desk;
    if (inside === undefined) return;
    const version = document.version;
    const params = { ...request(document), places: await desk.places.read(), of: { id: inside } };
    const webview = desk.panel.webview;
    const answer = await asked(this.#client(), webview, ports, params);
    if (answer === undefined || version !== document.version || inside !== desk.inside) return;
    const told = answer.ports === null ? {} : { answer: answer.ports };
    await webview.postMessage({ type: "ports", ...told, version });
  }

  /** The Work Process `one` drawn in a file begun or chosen for it, and opened. */
  async #draw(desk: Desk, how: "begin" | "choose", one: Opened, version: number): Promise<void> {
    const { document } = desk;
    const webview = desk.panel.webview;
    if (await this.#stale(desk, version)) return;
    if (document.isUntitled) {
      return refuse(webview, "Save the design first: a drawing stands beside it.");
    }
    const file = how === "begin"
      ? await begun(document.uri, one, this.#client(), webview)
      : await chosen(document.uri, webview);
    if (file === undefined) return;
    await this.#gesture(desk, { draw: { id: one.id, file } }, document.version);
    const drawn = { ...one, drawing: file };
    await this.#open(desk, drawn, await found(document.uri, drawn, this.#client()));
  }

  /** `work` done once what is being done to the design is. */
  #next(desk: Desk, work: () => Promise<void>): Promise<void> {
    const doing = desk.doing.then(work);
    desk.doing = doing.catch(() => {});
    return doing;
  }

  /** Whether the page shows an older text than the document has, which it is told. */
  async #stale(desk: Desk, version: number): Promise<boolean> {
    if (desk.steps.still(version)) return false;
    await refuse(desk.panel.webview, "Text changed. Retry the edit.");
    return true;
  }

  /** What was done on the canvas, made to the text and the places as the server says. */
  async #gesture(desk: Desk, done: unknown, version: number): Promise<void> {
    const { document, places, steps } = desk;
    const webview = desk.panel.webview;
    if (await this.#stale(desk, version)) return;
    const now = document.version;
    const input = request(document);
    const before = await places.read();
    const params = { ...input, places: before, view: desk.shown, gesture: done };
    const answer = await asked(this.#client(), webview, gesture, params);
    if (answer === undefined || await this.#stale(desk, version)) return;
    if (answer.clip !== undefined) {
      await vscode.env.clipboard.writeText(answer.clip);
      return;
    }
    const { selected, naming } = answer;
    await webview.postMessage({ type: "gestured", selected, ...(naming && { naming }) });
    if (answer.places !== undefined) await places.write(answer.places);
    if (answer.edit !== undefined) return applied(document, webview, now, answer.edit);
    const after = answer.places;
    if (after === undefined) return this.#views(desk);
    await steps.did({ undo: () => places.write(before), redo: () => places.write(after) });
    // An empty design tells of no step in it.
    if (input.text === "") await this.#views(desk);
  }

  /** The cluster's file, view by view, as the server answers it. */
  async #views(desk: Desk): Promise<void> {
    const { document, session } = desk;
    const webview = desk.panel.webview;
    session.clear();
    // The file as the editor names it, for the cluster's tooltip.
    const file = vscode.workspace.asRelativePath(document.uri, false);
    const version = document.version;
    const places = await desk.places.read();
    const params = { ...request(document), file, places, view: desk.shown };
    const answer = await asked(this.#client(), webview, views, params);
    if (version === document.version && answer !== undefined) {
      const snapshot = session.load(version, answer);
      await webview.postMessage({ type: "views", answer: snapshot, version });
      await this.#ports(desk);
    }
  }

  /**
   * The design saved and given to its cluster's nodes: the runtime signs each
   * node's slice, and refuses while it finds a problem.
   */
  async #publish(desk: Desk, version: number): Promise<void> {
    const { document } = desk;
    const webview = desk.panel.webview;
    if (await this.#stale(desk, version)) return;
    const settings = vscode.workspace.getConfiguration("xmip");
    const directory = settings.get<string>("slice.directory", "").trim();
    if (!vscode.workspace.isTrusted) {
      return refuse(webview, "Trust this workspace to publish a design from it.");
    }
    if (!isAbsolute(directory)) {
      return refuse(
        webview,
        "Set xmip.slice.directory to the folder the nodes take their design from.",
      );
    }
    if (document.isDirty && !await document.save()) {
      return refuse(webview, "The design was not saved, so it was not published.");
    }
    if (await this.#stale(desk, version)) return;
    const params = { ...request(document), directory };
    const answer = await asked(this.#client(), webview, publish, params);
    if (answer === undefined) return;
    await webview.postMessage({ type: "published", nodes: answer.nodes, directory });
  }

  /** An edit the webview asked for, made to the text as the server says. */
  async #edit(
    document: vscode.TextDocument,
    webview: vscode.Webview,
    change: unknown,
  ): Promise<void> {
    const version = document.version;
    const params = { ...request(document), edit: change };
    const answer = await asked(this.#client(), webview, edit, params);
    if (answer !== undefined) await applied(document, webview, version, answer);
  }
}
