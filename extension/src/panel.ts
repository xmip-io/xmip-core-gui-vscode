// The webview panel both designers open (ADR-0064, ADR-0066), placed once:
// its page, which loads one module script by nonce and one stylesheet from
// the extension's own folders and nothing inline or online; and its wiring,
// which draws the document again when its text changes, passes on what the
// webview sends, and goes with the panel.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { refuse } from "./asking.js";

/** A designer's page: its script, its stylesheet, its title and its body. */
export interface Page {
  /** The script, in the extension's out/webview. */
  readonly script: string;
  /** The stylesheet, in the extension's media. */
  readonly style: string;
  readonly title: string;
  readonly body: string;
}

/** What a designer does for its panel. */
interface Carrier<M> {
  /** The document drawn again, as its text is now. */
  readonly drawn: () => Promise<void>;
  /** One message from the webview, answered. */
  readonly received: (message: M) => Promise<void>;
}

/** `panel` showing `page` over `document`, carried by `carrier` until it closes. */
export function opened<M>(
  extension: vscode.Uri,
  document: vscode.TextDocument,
  panel: vscode.WebviewPanel,
  page: Page,
  carrier: Carrier<M>,
): void {
  const webview = panel.webview;
  const scripts = vscode.Uri.joinPath(extension, "out", "webview");
  const media = vscode.Uri.joinPath(extension, "media");
  webview.options = { enableScripts: true, localResourceRoots: [scripts, media] };
  webview.html = html(
    webview.cspSource,
    webview.asWebviewUri(vscode.Uri.joinPath(scripts, page.script)).toString(),
    webview.asWebviewUri(vscode.Uri.joinPath(media, page.style)).toString(),
    page,
  );

  const listening = vscode.Disposable.from(
    vscode.workspace.onDidChangeTextDocument((change) => {
      // VS Code can also announce a dirty-state change for the same revision.
      // Redrawing it twice can close the next form while its author is typing.
      if (
        change.contentChanges.length && change.document.uri.toString() === document.uri.toString()
      ) {
        void carried(webview, carrier.drawn());
      }
    }),
    webview.onDidReceiveMessage((message: M) => {
      void carried(webview, carrier.received(message));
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

/**
 * The webview's page: a module script and a stylesheet, nothing inline. The
 * script loads by nonce, and the modules it imports from the extension's own
 * webview folder by the webview's source.
 */
function html(source: string, script: string, style: string, page: Page): string {
  const nonce = randomBytes(16).toString("base64");
  const policy = [
    "default-src 'none'",
    `style-src ${source}`,
    `script-src 'nonce-${nonce}' ${source}`,
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${policy};">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style}">
<title>${page.title}</title>
</head>
<body>
${page.body}
<script type="module" nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}
