// The drawing of a Work Process on the cluster's canvas: which file beside
// the design it is in, and one begun or chosen where there is none. It is
// the file the canvas's places name; else the one whose process is the unit
// the Work Process runs, which a drawing compiles to.

import { posix } from "node:path";
import * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { asked, refuse } from "./asking.js";
import { processEdit, processView } from "./requests.js";

/** The Work Process the webview opens. */
export interface Opened {
  /** Its part on the canvas. */
  readonly id: string;
  readonly name: string;
  /** The unit it runs, where the design says one. */
  readonly unit?: string;
  /** The file the places say it is drawn in, from the design's folder. */
  readonly drawing?: string;
}

const extension = ".bpmn";

function beside(design: vscode.Uri, file: string): vscode.Uri {
  return vscode.Uri.joinPath(design, "..", ...file.split("/"));
}

async function text(at: vscode.Uri): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(at));
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") return undefined;
    throw error;
  }
}

/** The file `one` is drawn in, beside or beneath `design`; none where there is none yet. */
export async function found(
  design: vscode.Uri,
  one: Opened,
  client: LanguageClient | undefined,
): Promise<vscode.Uri | undefined> {
  if (one.drawing !== undefined) {
    const at = beside(design, one.drawing);
    if (await text(at) !== undefined) return at;
  }
  if (one.unit === undefined || client === undefined) return undefined;
  const folder = vscode.Uri.joinPath(design, "..");
  const drawings = await vscode.workspace.findFiles(
    new vscode.RelativePattern(folder, `**/*${extension}`),
    "**/{node_modules,target}/**",
  );
  for (const at of drawings.toSorted((a, b) => a.path.localeCompare(b.path))) {
    const params = { textDocument: { uri: at.toString() }, text: await text(at) ?? "" };
    // A file that is no design is no drawing of it either.
    const answer = await client.sendRequest(processView, params);
    if ("process" in answer && answer.process === one.unit) return at;
  }
  return undefined;
}

/**
 * A drawing begun for `one` in a new file beside `design`, named as the Work
 * Process is. Answers the file, from the design's folder.
 */
export async function begun(
  design: vscode.Uri,
  one: Opened,
  client: LanguageClient | undefined,
  webview: vscode.Webview,
): Promise<string | undefined> {
  const params = {
    textDocument: { uri: design.toString() },
    text: "",
    edit: { edit: "begin", process: one.unit ?? one.name },
  };
  const answer = await asked(client, webview, processEdit, params);
  if (answer === undefined) return undefined;
  const plain = one.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim();
  const base = plain === "" ? "Work Process" : plain;
  let file = `${base}${extension}`;
  for (let count = 2; await text(beside(design, file)) !== undefined; count += 1) {
    file = `${base} ${count}${extension}`;
  }
  await vscode.workspace.fs.writeFile(
    beside(design, file),
    new TextEncoder().encode(answer.newText),
  );
  return file;
}

/** A drawing chosen for a Work Process, from the design's folder. */
export async function chosen(
  design: vscode.Uri,
  webview: vscode.Webview,
): Promise<string | undefined> {
  const folder = vscode.Uri.joinPath(design, "..");
  const picked = await vscode.window.showOpenDialog({
    defaultUri: folder,
    filters: { "BPMN 2.0": [extension.slice(1)] },
    openLabel: "Use this drawing",
  });
  const at = picked?.[0];
  if (at === undefined) return undefined;
  const file = posix.relative(folder.path, at.path);
  if (!file.startsWith("..") && !posix.isAbsolute(file)) return file;
  await refuse(webview, "Choose a drawing beside the design or in a folder beneath it.");
  return undefined;
}
