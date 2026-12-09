// The designer (ADR-0064, amendment 2026-10-03): a custom editor over the
// cluster's one cluster.xmip, a view per artifact kind. It holds no rule. The
// webview draws what xmip-lsp answers and forwards what the developer does;
// the server asks the runtime's library, and xmip-core-configure says what
// the file means and how an edit changes the text. This file only carries
// messages between the two and applies the text edit the server returns, so
// the text editor and the designer are two views of one document and stay
// in step both ways.

import * as vscode from "vscode";
import type { LanguageClient, RequestParam, RequestType } from "vscode-languageclient/node";
import { applied, asked, request } from "./asking.js";
import { opened, type Page } from "./panel.js";
import { type Answer, edit, filterStructure, filterText, type Refusal, views } from "./requests.js";

/** The custom editor's view type, as package.json contributes it. */
export const viewType = "xmip.clusterDesigner";

/** What the webview sends. */
type FromView =
  | { readonly type: "ready" }
  | { readonly type: "edit"; readonly edit: unknown }
  | { readonly type: "filterText"; readonly structure: unknown }
  | { readonly type: "filterStructure"; readonly filter: string };

/** The cluster designer's page: its bar, its status line, its kinds and its view. */
const clusterPage: Page = {
  script: "designer.js",
  style: "designer.css",
  title: "Xmip cluster designer",
  body: `<header id="bar"><h1 id="title">Xmip cluster</h1></header>
<p id="said" role="status"></p>
<main><nav aria-label="Artifacts"><ul id="kinds"></ul></nav><section id="view"></section></main>`,
};

export class ClusterDesigner implements vscode.CustomTextEditorProvider {
  readonly #extension: vscode.Uri;
  readonly #client: () => LanguageClient | undefined;

  constructor(extension: vscode.Uri, client: () => LanguageClient | undefined) {
    this.#extension = extension;
    this.#client = client;
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const webview = panel.webview;
    opened(this.#extension, document, panel, clusterPage, {
      drawn: () => this.#views(document, webview),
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
        return this.#views(document, webview);
      case "edit":
        return this.#edit(document, webview, message.edit);
      case "filterText":
        return this.#ask(webview, filterText, { structure: message.structure }, "filterText");
      case "filterStructure":
        return this.#ask(webview, filterStructure, { filter: message.filter }, "filterStructure");
      default:
        return message satisfies never;
    }
  }

  /** The cluster's file, view by view, as the server answers it. */
  async #views(document: vscode.TextDocument, webview: vscode.Webview): Promise<void> {
    // The file as the editor names it, for the cluster's tooltip.
    const file = vscode.workspace.asRelativePath(document.uri, false);
    await this.#ask(webview, views, { ...request(document), file }, "views");
  }

  /** An edit the webview asked for, made to the text as the server says. */
  async #edit(
    document: vscode.TextDocument,
    webview: vscode.Webview,
    change: unknown,
  ): Promise<void> {
    const version = document.version;
    const answer = await asked(this.#client(), webview, edit, {
      ...request(document),
      edit: change,
    });
    if (answer !== undefined) {
      await applied(document, webview, version, answer);
    }
  }

  /** Ask the server and post what it answered to the webview as `type`. */
  async #ask<P>(
    webview: vscode.Webview,
    method: RequestType<P, Answer | Refusal, void>,
    params: NoInfer<RequestParam<P>>,
    type: string,
  ): Promise<void> {
    const answer = await asked(this.#client(), webview, method, params);
    if (answer !== undefined) {
      await webview.postMessage({ type, answer });
    }
  }
}
