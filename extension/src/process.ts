// The Work Process designer (ADR-0066, amendment 2026-10-22): a custom
// editor over a .bpmn design, drawn as BPMN 2.0 and saved as standard BPMN
// 2.0 XML with its BPMN DI, so every other BPMN tool opens it. It holds no
// rule. The webview draws what xmip-lsp answers and forwards what the
// developer does; the server asks the runtime's library, and the design
// format says what the design means, how an edit changes the text and what
// it compiles to. This file carries messages, applies the text edit the
// server returns, and writes the Work Process unit a compile answers beside
// the design.

import { posix } from "node:path";
import * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { applied, asked, request } from "./asking.js";
import { opened, type Page } from "./panel.js";
import { processCompile, processEdit, processView } from "./requests.js";

/** The custom editor's view type, as package.json contributes it. */
export const processViewType = "xmip.processDesigner";

/** What the webview sends. */
type FromView =
  | { readonly type: "ready" }
  | { readonly type: "edit"; readonly edit: unknown }
  | { readonly type: "compile" };

/** The Work Process designer's page: its bar, status line, palette, canvas and panel. */
const processPage: Page = {
  script: "process.js",
  style: "process.css",
  title: "Xmip Work Process designer",
  body: `<header id="bar"><h1 id="title">Xmip Work Process</h1>
<button id="compile" type="button">Compile</button></header>
<p id="said" role="status"></p>
<main class="process"><nav id="palette" aria-label="Steps"></nav>
<section id="canvas-holder"></section><aside id="properties"></aside></main>`,
};

export class ProcessDesigner implements vscode.CustomTextEditorProvider {
  readonly #extension: vscode.Uri;
  readonly #client: () => LanguageClient | undefined;

  constructor(extension: vscode.Uri, client: () => LanguageClient | undefined) {
    this.#extension = extension;
    this.#client = client;
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const webview = panel.webview;
    opened(this.#extension, document, panel, processPage, {
      drawn: () => this.#drawn(document, webview),
      received: (message: FromView) => this.#received(document, webview, message),
    });
  }

  /** One message from the webview, answered by the server. */
  async #received(
    document: vscode.TextDocument,
    webview: vscode.Webview,
    message: FromView,
  ): Promise<void> {
    switch (message.type) {
      case "ready":
        return this.#drawn(document, webview);
      case "edit":
        return this.#edit(document, webview, message.edit);
      case "compile":
        return this.#compile(document, webview);
      default:
        return message satisfies never;
    }
  }

  /** The design as the server draws it. */
  async #drawn(document: vscode.TextDocument, webview: vscode.Webview): Promise<void> {
    const answer = await asked(this.#client(), webview, processView, request(document));
    if (answer !== undefined) {
      await webview.postMessage({ type: "diagram", answer });
    }
  }

  /** An edit the webview asked for, made to the text as the server says. */
  async #edit(
    document: vscode.TextDocument,
    webview: vscode.Webview,
    edit: unknown,
  ): Promise<void> {
    const version = document.version;
    const params = { ...request(document), edit };
    const answer = await asked(this.#client(), webview, processEdit, params);
    if (answer !== undefined) {
      await applied(document, webview, version, answer);
    }
  }

  /**
   * The design compiled into its Work Process unit, written beside it in a
   * folder of its crate's name, each file at the path the server gives it:
   * the crate's Cargo.toml and src/lib.rs, and module.toml, the [[modules]]
   * entry for cluster.xmip. The name is asked of the server as typed: a
   * blank one, or one cargo refuses, is refused there, in words, and posted
   * like any refusal.
   */
  async #compile(document: vscode.TextDocument, webview: vscode.Webview): Promise<void> {
    const module = await vscode.window.showInputBox({
      prompt: "The Work Process unit's module name",
      placeHolder: "orders-flow",
    });
    if (module === undefined) {
      return;
    }
    const design = posix.basename(document.uri.path);
    const params = { ...request(document), design, module };
    const compiled = await asked(this.#client(), webview, processCompile, params);
    if (compiled === undefined) {
      return;
    }
    const folder = vscode.Uri.joinPath(document.uri, "..", compiled.crate);
    // Each file's bytes are its own: the file system keeps what it is given.
    const encoder = new TextEncoder();
    for (const file of compiled.files) {
      const at = vscode.Uri.joinPath(folder, file.path);
      await vscode.workspace.fs.writeFile(at, encoder.encode(file.text));
    }
    await webview.postMessage({ type: "compiled", folder: compiled.crate });
  }
}
