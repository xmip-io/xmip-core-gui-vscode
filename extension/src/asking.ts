// What both designers do with xmip-lsp, placed once: ask it, posting its
// refusal to the webview where it refuses; and apply the one text edit it
// answers, unless the document changed meanwhile. A refusal is the request's
// answer, `{ refused }` (server.rs), so nothing here catches one.

import * as vscode from "vscode";
import type { LanguageClient, RequestParam, RequestType } from "vscode-languageclient/node";
import type { DocumentText, Refusal, TextEdit } from "./requests.js";

/** Whether `answer` is the server's refusal. */
function isRefusal(answer: object): answer is Refusal {
  return "refused" in answer && typeof answer.refused === "string";
}

/** Tell the webview the request was refused, and why. */
export async function refuse(webview: vscode.Webview, reason: string): Promise<void> {
  await webview.postMessage({ type: "refused", reason });
}

/**
 * The server's answer, or undefined once its refusal was posted. The
 * parameters are typed as the client types them, by the request alone.
 */
export async function asked<P, R extends object>(
  client: LanguageClient | undefined,
  webview: vscode.Webview,
  type: RequestType<P, R | Refusal, void>,
  params: NoInfer<RequestParam<P>>,
): Promise<R | undefined> {
  if (client === undefined) {
    await refuse(webview, "xmip-lsp is not running.");
    return undefined;
  }
  const answer = await client.sendRequest(type, params);
  if (isRefusal(answer)) {
    await refuse(webview, answer.refused);
    return undefined;
  }
  return answer;
}

/** `answer` made to `document`, where it is still at `version`. */
export async function applied(
  document: vscode.TextDocument,
  webview: vscode.Webview,
  version: number,
  answer: TextEdit,
): Promise<void> {
  if (document.version !== version) {
    await refuse(webview, "The text changed meanwhile; do it again.");
    return;
  }
  const { start, end } = answer.range;
  const change = new vscode.WorkspaceEdit();
  change.replace(
    document.uri,
    new vscode.Range(start.line, start.character, end.line, end.character),
    answer.newText,
  );
  await vscode.workspace.applyEdit(change);
}

/** The document as a request names it: its uri, and its text as it is now. */
export function request(document: vscode.TextDocument): DocumentText {
  return { textDocument: { uri: document.uri.toString() }, text: document.getText() };
}
