// Where the parts of a design stand on the canvas, kept in a file beside it
// and never in it: `cluster.xmip` has `cluster.canvas.toml`. What the file
// says is the server's; here it is read and written.

import * as vscode from "vscode";

export class Places {
  readonly #at: vscode.Uri | undefined;
  /** The places of a design never saved, which has nothing beside it. */
  #unsaved = "";

  constructor(design: vscode.Uri) {
    const path = `${design.path.replace(/\.xmip$/, "")}.canvas.toml`;
    this.#at = design.scheme === "untitled" ? undefined : design.with({ path });
  }

  /** The file's text; none yet is empty. */
  async read(): Promise<string> {
    if (this.#at === undefined) return this.#unsaved;
    try {
      return new TextDecoder().decode(await vscode.workspace.fs.readFile(this.#at));
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") return "";
      throw error;
    }
  }

  async write(text: string): Promise<void> {
    if (this.#at === undefined) this.#unsaved = text;
    else await vscode.workspace.fs.writeFile(this.#at, new TextEncoder().encode(text));
  }
}
