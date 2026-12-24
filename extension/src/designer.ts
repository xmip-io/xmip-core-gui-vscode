// The designer (ADR-0064, amendment 2026-10-03): a custom editor over the
// cluster's one cluster.xmip, one canvas for every artifact. The
// webview draws what xmip-lsp answers and forwards what the developer does;
// the server asks the runtime's library, and xmip-core-configure says what
// the file means and how an edit changes the text. This file only carries
// messages between the two and applies the text edit the server returns, so
// the text editor and the designer are two views of one document and stay
// in step both ways.

import * as vscode from "vscode";
import type { LanguageClient, RequestParam, RequestType } from "vscode-languageclient/node";
import { applied, asked, request } from "./asking.js";
import { liveCheck } from "./liveCheck.js";
import { opened, type Page } from "./panel.js";
import { type Answer, edit, filterStructure, filterText, type Refusal, views } from "./requests.js";
import { Session } from "./verification.js";

/** The custom editor's view type, as package.json contributes it. */
export const viewType = "xmip.clusterDesigner";

/** What the webview sends. */
type FromView =
  | { readonly type: "ready" }
  | { readonly type: "verify"; readonly version: number; readonly id: number }
  | { readonly type: "text"; readonly line?: number }
  | { readonly type: "edit"; readonly edit: unknown; readonly version: number }
  | { readonly type: "filterText"; readonly structure: unknown }
  | { readonly type: "filterStructure"; readonly filter: string };

/** The cluster designer's page: its bar, its status line, its kinds and its view. */
const clusterPage: Page = {
  script: "designer.js",
  style: "designer.css",
  title: "Xmip cluster designer",
  body: `<header id="bar"><h1 id="title">Xmip cluster</h1></header>
<p id="said" role="status"></p>
<main class="studio">
  <nav aria-label="Toolboxes">
    <h2>Toolboxes</h2>
    <input id="find" type="search" placeholder="Find an artifact" aria-label="Find an artifact">
    <ul id="kinds"></ul>
  </nav>
  <section id="board" aria-label="Cluster canvas"></section>
  <section id="view" aria-label="Properties"></section>
</main>
<section id="issues" aria-label="Problems" aria-live="polite"></section>`,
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
    const listener = vscode.languages.onDidChangeDiagnostics((change) => {
      if (change.uris.some((uri) => uri.toString() === document.uri.toString())) {
        void this.#diagnostics(document, webview);
      }
    });
    const session = new Session(() => vscode.workspace.isTrusted, liveCheck(this.#client));
    panel.onDidDispose(() => {
      listener.dispose();
      session.clear();
    });
    opened(this.#extension, document, panel, clusterPage, {
      drawn: async () => {
        session.clear();
        await webview.postMessage({ type: "invalidate" });
        await this.#views(document, webview, session);
      },
      received: (message: FromView) => this.#received(document, webview, message, session),
    });
  }

  /** One message from the webview, answered by the server. */
  async #received(
    document: vscode.TextDocument,
    webview: vscode.Webview,
    message: FromView,
    session: Session,
  ): Promise<void> {
    switch (message.type) {
      case "ready":
        return this.#views(document, webview, session);
      case "verify":
        return session.verify(document, webview, message.version, message.id);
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
        if (message.version !== document.version) {
          await webview.postMessage({ type: "refused", reason: "Text changed. Retry the edit." });
          return;
        }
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
  async #views(
    document: vscode.TextDocument,
    webview: vscode.Webview,
    session: Session,
  ): Promise<void> {
    session.clear();
    // The file as the editor names it, for the cluster's tooltip.
    const file = vscode.workspace.asRelativePath(document.uri, false);
    const version = document.version;
    const answer = await asked(this.#client(), webview, views, { ...request(document), file });
    if (version === document.version && answer !== undefined) {
      const snapshot = session.load(version, answer);
      await webview.postMessage({ type: "views", answer: snapshot, version });
    }
    await this.#diagnostics(document, webview);
  }

  async #diagnostics(document: vscode.TextDocument, webview: vscode.Webview): Promise<void> {
    const issues = vscode.languages.getDiagnostics(document.uri)
      .filter((item) => item.severity <= vscode.DiagnosticSeverity.Warning)
      .map((item) => ({
        line: item.range.start.line,
        error: item.severity === vscode.DiagnosticSeverity.Error,
        message: item.message,
      }));
    await webview.postMessage({ type: "issues", issues });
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
