// A Work Process's drawing on a webview, whichever page shows it: the
// design's own editor, or the cluster's canvas with the Work Process opened
// in place. It carries messages, applies the text edit the server returns,
// and writes the Work Process unit a compile answers beside the design.

import { posix } from "node:path";
import * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { applied, asked, request, rewritten } from "./asking.js";
import { processCompile, processEdit, processView } from "./requests.js";
import type { Steps } from "./steps.js";

/** What the webview sends of a drawing. */
export type FromDrawing =
  | { readonly type: "process"; readonly edit: unknown }
  | { readonly type: "compile" };

/** What the page draws it in. */
export const drawingBody =
  `<main class="process"><section id="receives" aria-label="Ports that receive"></section>
<section id="canvas-holder" aria-label="The drawing"></section>
<section id="publishes" aria-label="Ports that publish"></section></main>`;

/** The scale of what is drawn, in the bar of either page. */
export const scaleBar = `<div class="view-scale" role="group" aria-label="Canvas view controls">
    <button type="button" class="act" id="zoom-out" aria-label="Zoom out"
      title="Zoom out (-)">−</button>
    <output id="scale" aria-live="polite">Fit</output>
    <button type="button" class="act" id="zoom-in" aria-label="Zoom in"
      title="Zoom in (+, or Ctrl and the wheel)">+</button>
    <button type="button" class="act" id="fit" title="Fit the whole design (Home)">Fit</button>
  </div>`;

export class Drawing {
  readonly #at: vscode.Uri;
  readonly #webview: vscode.Webview;
  readonly #client: () => LanguageClient | undefined;
  readonly #steps: Steps | undefined;

  /**
   * With `steps`, the drawing is shown within another design: each edit is
   * one of that design's steps, and is saved as it is made, unless the file
   * has unsaved changes of its own editor.
   */
  constructor(
    at: vscode.Uri,
    webview: vscode.Webview,
    client: () => LanguageClient | undefined,
    steps?: Steps,
  ) {
    this.#at = at;
    this.#webview = webview;
    this.#client = client;
    this.#steps = steps;
  }

  /** Whether it is the design at `uri`. */
  is(uri: vscode.Uri): boolean {
    return uri.toString() === this.#at.toString();
  }

  /** The design as the server draws it; answers the process it is. */
  async drawn(): Promise<string | undefined> {
    const design = request(await this.#document());
    const answer = await asked(this.#client(), this.#webview, processView, design);
    if (answer === undefined) return undefined;
    await this.#webview.postMessage({ type: "diagram", answer });
    return "process" in answer && typeof answer.process === "string" ? answer.process : undefined;
  }

  received(message: FromDrawing): Promise<void> {
    return message.type === "process" ? this.#edit(message.edit) : this.#compile();
  }

  /** The document: VS Code closes one no editor shows, and opens it again. */
  async #document(): Promise<vscode.TextDocument> {
    return vscode.workspace.openTextDocument(this.#at);
  }

  /** An edit the webview asked for, made to the text as the server says. */
  async #edit(edit: unknown): Promise<void> {
    const document = await this.#document();
    const { version, isDirty } = document;
    const before = document.getText();
    const params = { ...request(document), edit };
    const answer = await asked(this.#client(), this.#webview, processEdit, params);
    if (answer === undefined) return;
    await applied(document, this.#webview, version, answer);
    if (this.#steps === undefined) return;
    if (!isDirty) await document.save();
    const after = document.getText();
    if (after === before) return;
    await this.#steps.did({
      undo: () => rewritten(this.#at, this.#webview, after, before),
      redo: () => rewritten(this.#at, this.#webview, before, after),
    });
  }

  /**
   * The design compiled into its Work Process unit, written beside it in a
   * folder of its crate's name, each file at the path the server gives it:
   * the crate's Cargo.toml and src/lib.rs, and module.toml, the [[modules]]
   * entry for cluster.xmip. The name is asked of the server as typed: a
   * blank one, or one cargo refuses, is refused there, in words, and posted
   * like any refusal.
   */
  async #compile(): Promise<void> {
    const module = await vscode.window.showInputBox({
      prompt: "The Work Process unit's module name",
      placeHolder: "orders-flow",
    });
    if (module === undefined) {
      return;
    }
    const document = await this.#document();
    const design = posix.basename(this.#at.path);
    const params = { ...request(document), design, module };
    const compiled = await asked(this.#client(), this.#webview, processCompile, params);
    if (compiled === undefined) {
      return;
    }
    const folder = vscode.Uri.joinPath(this.#at, "..", compiled.crate);
    // Each file's bytes are its own: the file system keeps what it is given.
    const encoder = new TextEncoder();
    for (const file of compiled.files) {
      const at = vscode.Uri.joinPath(folder, file.path);
      await vscode.workspace.fs.writeFile(at, encoder.encode(file.text));
    }
    await this.#webview.postMessage({ type: "compiled", folder: compiled.crate });
  }
}
