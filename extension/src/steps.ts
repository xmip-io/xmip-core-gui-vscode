// What a designer does beside the design's text, as steps VS Code undoes
// with the text's own: where a part stands, and what a Work Process is drawn
// as, are in files of their own. A step is put among the text's by an edit
// that changes nothing in it, so Undo and Redo, by the keys or in the Edit
// menu, come to it in its turn and are told to it by the same event.

import * as vscode from "vscode";

/** One step, already done: what takes it back, and what does it again. */
export interface Step {
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

export class Steps {
  readonly #document: vscode.TextDocument;
  readonly #done: Step[] = [];
  readonly #undone: Step[] = [];
  #text: string;
  #since: number;

  constructor(document: vscode.TextDocument) {
    this.#document = document;
    this.#text = document.getText();
    this.#since = document.version;
  }

  /** `step` was done: Undo takes it back before anything done earlier. */
  async did(step: Step): Promise<void> {
    this.#done.push(step);
    this.#undone.length = 0;
    // A text of nothing holds nothing to put in place of itself, so the step
    // stands and is not taken back.
    const first = new vscode.Range(0, 0, 0, 1);
    const same = new vscode.WorkspaceEdit();
    same.replace(this.#document.uri, first, this.#text.slice(0, 1));
    await vscode.workspace.applyEdit(same);
  }

  /** The document changed, by an undo, a redo or a new step. */
  async changed(reason: vscode.TextDocumentChangeReason | undefined): Promise<void> {
    const text = this.#document.getText();
    if (text !== this.#text) {
      this.#text = text;
      this.#since = this.#document.version;
      if (reason === undefined) this.#undone.length = 0;
      return;
    }
    if (reason === vscode.TextDocumentChangeReason.Undo) {
      await back(this.#done, this.#undone, (step) => step.undo());
    } else if (reason === vscode.TextDocumentChangeReason.Redo) {
      await back(this.#undone, this.#done, (step) => step.redo());
    }
  }

  /** Whether the text is still what it was at `version`: a step changes none of it. */
  still(version: number): boolean {
    return version >= this.#since && version <= this.#document.version;
  }
}

async function back(from: Step[], to: Step[], act: (step: Step) => Promise<void>): Promise<void> {
  const step = from.pop();
  if (step === undefined) return;
  to.push(step);
  await act(step);
}
