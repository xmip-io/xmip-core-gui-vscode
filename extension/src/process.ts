// The Work Process designer (ADR-0066, amendment 2026-10-22): a custom
// editor over a .bpmn design, drawn as BPMN 2.0 and saved as standard BPMN
// 2.0 XML with its BPMN DI, so every other BPMN tool opens it. It holds no
// rule. The webview draws what xmip-lsp answers and forwards what the
// developer does; the server asks the runtime's library, and the design
// format says what the design means, how an edit changes the text and what
// it compiles to. What it carries is drawing.ts's.

import * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { filtered, type FromFilter } from "./asking.js";
import { dockBar, type Docked } from "./docked.js";
import { Drawing, drawingBody, type FromDrawing, scaleBar } from "./drawing.js";
import type { Page } from "./page.js";
import { opened } from "./panel.js";
import { Ports } from "./ports.js";
import { Steps } from "./steps.js";

/** The custom editor's view type, as package.json contributes it. */
export const processViewType = "xmip.processDesigner";

/** What the webview sends. */
type FromView =
  | { readonly type: "ready" }
  | { readonly type: "gesture"; readonly gesture: unknown; readonly version: number }
  | FromFilter
  | FromDrawing;

/** The Work Process designer's page: its bar, status line and canvas. */
const processPage: Page = {
  script: "process.js",
  styles: ["out/webview/xmip.css", "media/process.css", "media/designer.css"],
  as: "inside",
  title: "Xmip Work Process designer",
  body: `<header id="bar"><h1 id="inside">Xmip Work Process</h1>
${scaleBar}
${dockBar}
<button type="button" class="act" id="compile"
  title="Compile the drawing into its Work Process unit">Compile</button></header>
<p id="said" role="status"></p>
${drawingBody}`,
};

export class ProcessDesigner implements vscode.CustomTextEditorProvider {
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
    const { webview } = panel;
    const drawing = new Drawing(document.uri, webview, this.#client);
    const steps = new Steps(document);
    const ports = new Ports(document.uri, webview, this.#client, steps);
    // One thing is whole before the next: a port is changed in the design as it was drawn.
    let doing = Promise.resolve();
    const next = (work: () => Promise<void>): Promise<void> => {
      const done = doing.then(work);
      doing = done.catch(() => {});
      return done;
    };
    const drawn = async (): Promise<void> => {
      const process = await drawing.drawn();
      if (process !== undefined) await ports.drawn(process);
    };
    opened(this.#extension, document, panel, processPage, this.#docked, {
      drawn: (reason) =>
        next(async () => {
          await steps.changed(reason);
          await drawn();
        }),
      beside: async (uri) => {
        if (ports.concerns(uri)) await next(() => ports.drawn());
      },
      received: (message: FromView) => {
        switch (message.type) {
          case "ready":
            return next(drawn);
          case "gesture":
            return next(() => ports.did(message.gesture, message.version));
          case "filterText":
          case "filterStructure":
            return filtered(this.#client(), webview, message);
          default:
            return next(() => drawing.received(message));
        }
      },
    });
  }
}
