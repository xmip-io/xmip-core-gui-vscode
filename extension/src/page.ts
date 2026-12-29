// A webview's page, placed once for the designers and the views docked beside
// them: one module script by nonce and stylesheets, all from the extension's
// own folders and nothing inline or online.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";

export interface Page {
  /** The script, in the extension's out/webview. */
  readonly script: string;
  /** The stylesheets, by their paths in the extension, the last word last. */
  readonly styles: readonly string[];
  readonly title: string;
  /** What it is, where it is no cluster's canvas: a Work Process's drawing, or a docked view. */
  readonly as?: "inside" | "docked";
  readonly body: string;
}

/** `page` written in `webview`. */
export function write(extension: vscode.Uri, webview: vscode.Webview, page: Page): void {
  const scripts = vscode.Uri.joinPath(extension, "out", "webview");
  const media = vscode.Uri.joinPath(extension, "media");
  webview.options = { enableScripts: true, localResourceRoots: [scripts, media] };
  webview.html = html(
    webview.cspSource,
    webview.asWebviewUri(vscode.Uri.joinPath(scripts, page.script)).toString(),
    page.styles.map((style) =>
      webview.asWebviewUri(vscode.Uri.joinPath(extension, ...style.split("/"))).toString()
    ),
    page,
  );
}

/**
 * The page itself. The script loads by nonce, and the modules it imports from
 * the extension's own webview folder by the webview's source.
 */
function html(source: string, script: string, styles: readonly string[], page: Page): string {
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
${styles.map((style) => `<link rel="stylesheet" href="${style}">`).join("\n")}
<title>${page.title}</title>
</head>
<body class="themed${page.as === undefined ? "" : ` ${page.as}`}">
${page.body}
<script type="module" nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}
