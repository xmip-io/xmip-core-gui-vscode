// The ports of a Work Process whose drawing is open in an editor of its own.
// They are Subscriptions of the cluster's design, which is a file of its own
// beside the drawing or in a folder above it: it is found there, asked for the
// ports, and changed as a gesture on its canvas would change it.

import { posix } from "node:path";
import * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { applied, asked, refuse, request, rewritten } from "./asking.js";
import { Places } from "./places.js";
import { gesture, ports } from "./requests.js";
import type { Steps } from "./steps.js";

/** The designs a drawing at `at` may be of: beside it first, then folder by folder above. */
async function designs(at: vscode.Uri): Promise<vscode.Uri[]> {
  const top = vscode.workspace.getWorkspaceFolder(at)?.uri.path;
  const found: vscode.Uri[] = [];
  for (let folder = posix.dirname(at.path);; folder = posix.dirname(folder)) {
    const here = at.with({ path: folder });
    const entries = await vscode.workspace.fs.readDirectory(here);
    const names = entries.filter(([name, type]) =>
      type === vscode.FileType.File && name.endsWith(".xmip")
    );
    found.push(...names.map(([name]) => vscode.Uri.joinPath(here, name)));
    if (top === undefined || folder === top || folder === posix.dirname(folder)) return found;
  }
}

export class Ports {
  readonly #at: vscode.Uri;
  readonly #webview: vscode.Webview;
  readonly #client: () => LanguageClient | undefined;
  readonly #steps: Steps;
  /** The process the drawing is of. */
  #process = "";
  /** The design the ports shown are of, and its text as they were read. */
  #shown: { readonly design: vscode.Uri; readonly text: string } | undefined;
  /** How often the ports were told: the revision the page shows. */
  #told = 0;

  constructor(
    at: vscode.Uri,
    webview: vscode.Webview,
    client: () => LanguageClient | undefined,
    steps: Steps,
  ) {
    this.#at = at;
    this.#webview = webview;
    this.#client = client;
    this.#steps = steps;
  }

  /** Whether a change to the document at `uri` may change the ports. */
  concerns(uri: vscode.Uri): boolean {
    return uri.path.endsWith(".xmip");
  }

  /** The ports as the design has them now, of `process` where it is told. */
  async drawn(process = this.#process): Promise<void> {
    this.#process = process;
    const client = this.#client();
    if (client === undefined) return;
    this.#shown = undefined;
    this.#told += 1;
    const version = this.#told;
    for (const design of await designs(this.#at)) {
      const document = await vscode.workspace.openTextDocument(design);
      const file = posix.relative(posix.dirname(design.path), this.#at.path);
      const input = request(document);
      const places = await new Places(design).read();
      const answer = await client.sendRequest(ports, { ...input, places, of: { file, process } });
      // A file that is no cluster's design is none of this drawing either.
      if (!("ports" in answer) || answer.ports === null) continue;
      this.#shown = { design, text: input.text };
      const named = vscode.workspace.asRelativePath(design, false);
      await this.#webview.postMessage({
        type: "ports",
        answer: answer.ports,
        version,
        design: named,
      });
      return;
    }
    await this.#webview.postMessage({ type: "ports", version });
  }

  /** What was done to a port, made to the design and its places as the server says. */
  async did(done: unknown, version: number): Promise<void> {
    if (this.#shown === undefined) return;
    const { design, text } = this.#shown;
    const webview = this.#webview;
    const document = await vscode.workspace.openTextDocument(design);
    if (version !== this.#told || document.getText() !== text) {
      return refuse(webview, "The cluster design changed. Retry the edit.");
    }
    const places = new Places(design);
    const before = await places.read();
    const { version: now, isDirty } = document;
    const params = { ...request(document), places: before, view: "design", gesture: done };
    const answer = await asked(this.#client(), webview, gesture, params);
    if (answer === undefined) return;
    await webview.postMessage({ type: "gestured", selected: answer.selected });
    const { places: kept = before, edit } = answer;
    if (kept !== before) await places.write(kept);
    if (edit !== undefined) {
      await applied(document, webview, now, edit);
      if (!isDirty) await document.save();
    }
    const after = document.getText();
    if (after === text && kept === before) return this.drawn();
    const back = async (was: string, then: string, stands: string): Promise<void> => {
      if (was !== then) await rewritten(design, webview, was, then);
      await places.write(stands);
      await this.drawn();
    };
    await this.#steps.did({
      undo: () => back(after, text, before),
      redo: () => back(text, after, kept),
    });
    await this.drawn();
  }
}
