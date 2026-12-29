// What both designers do with xmip-lsp, placed once: ask it, posting its
// refusal to the webview where it refuses; and apply the one text edit it
// answers, unless the document changed meanwhile. A refusal is the request's
// answer, `{ refused }` (server.rs), so nothing here catches one.

import { posix } from "node:path";
import * as vscode from "vscode";
import type { LanguageClient, RequestParam, RequestType } from "vscode-languageclient/node";
import {
  type Answer,
  type DocumentText,
  filterStructure,
  filterText,
  type Refusal,
  type TextEdit,
} from "./requests.js";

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

/**
 * The text `was` of the file at `at` made `now`, where nothing else changed
 * it meanwhile; saved, unless its own editor holds unsaved changes.
 */
export async function rewritten(
  at: vscode.Uri,
  webview: vscode.Webview,
  was: string,
  now: string,
): Promise<void> {
  const document = await vscode.workspace.openTextDocument(at);
  const { isDirty } = document;
  if (document.getText() !== was) {
    const name = posix.basename(at.path);
    return refuse(webview, `${name} was changed elsewhere, so it is left as it is.`);
  }
  const change = new vscode.WorkspaceEdit();
  const end = document.lineAt(document.lineCount - 1).range.end;
  change.replace(at, new vscode.Range(0, 0, end.line, end.character), now);
  await vscode.workspace.applyEdit(change);
  if (!isDirty) await document.save();
}

/** A filter being changed in the Properties, asked for in its other shape. */
export type FromFilter =
  | { readonly type: "filterText"; readonly structure: unknown; ticket?: number }
  | { readonly type: "filterStructure"; readonly filter: string; ticket?: number };

/** The filter's text or its rows, posted to the webview that asked. */
export async function filtered(
  client: LanguageClient | undefined,
  webview: vscode.Webview,
  message: FromFilter,
): Promise<void> {
  const { type, ticket } = message;
  const answer: Answer | undefined = message.type === "filterText"
    ? await asked(client, webview, filterText, { structure: message.structure })
    : await asked(client, webview, filterStructure, { filter: message.filter });
  if (answer === undefined) return;
  await webview.postMessage({ type, answer, ...(ticket !== undefined && { ticket }) });
}
