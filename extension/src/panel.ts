// The webview panel both designers open (ADR-0064, ADR-0066), placed once:
// its page (page.ts), the Toolbox and the Properties docked beside it, and
// its wiring, which draws the document again when its text changes, passes on
// what the webview sends, and goes with the panel.

import * as vscode from "vscode";
import { refuse } from "./asking.js";
import type { Docked } from "./docked.js";
import { type Page, write } from "./page.js";

/** What a designer does for its panel. */
interface Carrier<M> {
  /** The document drawn again, as its text is now: undone or redone to it, or changed. */
  readonly drawn: (reason: vscode.TextDocumentChangeReason | undefined) => Promise<void>;
  /** Another document changed, which the page may show something of. */
  readonly beside?: (uri: vscode.Uri) => Promise<void>;
  /** One message from the webview, answered. */
  readonly received: (message: M) => Promise<void>;
}

/** `panel` showing `page` over `document`, carried by `carrier` until it closes. */
export function opened<M>(
  extension: vscode.Uri,
  document: vscode.TextDocument,
  panel: vscode.WebviewPanel,
  page: Page,
  docked: Docked,
  carrier: Carrier<M>,
): void {
  const webview = panel.webview;
  write(extension, webview, page);
  const received = (message: unknown): void => {
    void carried(webview, carrier.received(message as M));
  };
  const heard = docked.joined(panel, received);

  const listening = vscode.Disposable.from(
    vscode.workspace.onDidChangeTextDocument((change) => {
      // VS Code can also announce a dirty-state change for the same revision.
      // Redrawing it twice can close the next form while its author is typing.
      if (change.contentChanges.length === 0) return;
      const own = change.document.uri.toString() === document.uri.toString();
      const work = own ? carrier.drawn(change.reason) : carrier.beside?.(change.document.uri);
      if (work !== undefined) void carried(webview, work);
    }),
    webview.onDidReceiveMessage((message: unknown) => {
      if (!heard(message)) received(message);
    }),
  );
  panel.onDidDispose(() => {
    listening.dispose();
  });
}

/**
 * `work` done. A refusal is the server's answer and never reaches here; what
 * does is a request that failed on its way, such as one the server could not
 * read or a client that stopped, and the webview is told it as a refusal.
 */
async function carried(webview: vscode.Webview, work: Promise<void>): Promise<void> {
  try {
    await work;
  } catch (error) {
    await refuse(webview, error instanceof Error ? error.message : String(error));
  }
}
