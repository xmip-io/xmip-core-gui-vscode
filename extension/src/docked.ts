// The Toolbox and the Properties (ADR-0064, amendment 2026-12-29): two views
// of VS Code's own, which the developer hides, shows and places as any other,
// beside whichever designer is in front. They show what its canvas tells
// them, and what is done in them goes to that canvas or, an edit, the way the
// canvas's own edits go. Nothing is decided here.

import * as vscode from "vscode";
import { type Page, write } from "./page.js";

type Side = "toolbox" | "properties";
const sides: readonly Side[] = ["toolbox", "properties"];

const styles = ["out/webview/xmip.css", "media/designer.css"];
const pages: Readonly<Record<Side, Page>> = {
  toolbox: {
    script: "toolboxes.js",
    styles,
    title: "Toolbox",
    as: "docked",
    body: `<input id="find" type="search" placeholder="Find a tool" aria-label="Find a tool">
<div id="kinds"></div>`,
  },
  properties: {
    script: "inspection.js",
    styles,
    title: "Properties",
    as: "docked",
    body: `<p id="said" role="status"></p>
<aside id="view" class="topology-inspector" aria-label="Properties"></aside>`,
  },
};

/** The buttons in a designer's bar that show or hide the two. */
export const dockBar = `<div class="view-scale" role="group" aria-label="Toolbox and Properties">
    <button type="button" class="act" id="toggle-toolbox"
      title="Show or hide the Toolbox. Drag its title to place it elsewhere">Toolbox</button>
    <button type="button" class="act" id="toggle-properties"
      title="Show or hide the Properties. Drag their title to place them elsewhere">Properties</button>
  </div>`;

/** What a canvas says that is for the two, or of them. */
type FromCanvas =
  | {
    readonly type: "docked";
    readonly side: Side;
    readonly kept: "anew" | "more" | "once";
    readonly show?: boolean;
    readonly message: { readonly type: string };
  }
  | { readonly type: "toggle"; readonly side: Side }
  | { readonly type: "front" };

/** What one of the two says; anything else is an edit, as the canvas would send it. */
type FromSide =
  | { readonly type: "ready" }
  | { readonly type: "front" }
  | { readonly type: "canvas"; readonly message: unknown };

/** One designer's canvas, and what it last told each of the two. */
interface Canvas {
  readonly panel: vscode.WebviewPanel;
  readonly received: (message: unknown) => void;
  readonly told: Readonly<Record<Side, Map<string, unknown>>>;
}

/** One of the two, where it is shown. */
interface Dock {
  view?: vscode.WebviewView | undefined;
  /** Whether its page listens. */
  ready: boolean;
  /** What it is told once it does, beside what is kept. */
  waiting: unknown[];
  /** Which of `closing` closes the place it stands in, as far as is known. */
  closes: number;
  /** Whether that was tried and the view is still to go. */
  tried: boolean;
}

/**
 * What closes each place a view may be docked in. VS Code tells no extension
 * where its view stands, so the place it was last closed in is tried first.
 */
const closing = [
  "workbench.action.closeSidebar",
  "workbench.action.closeAuxiliaryBar",
  "workbench.action.closePanel",
] as const;
const nothing = { type: "nothing" };
/** Where it is remembered that the two were brought out in this workspace. */
const shownOnce = "xmip.docked";

function typed(message: unknown): string | undefined {
  return typeof message === "object" && message !== null && "type" in message
    ? String(message.type)
    : undefined;
}

export class Docked {
  readonly #extension: vscode.Uri;
  readonly #memory: vscode.Memento;
  readonly #docks: Readonly<Record<Side, Dock>> = {
    toolbox: { ready: false, waiting: [], closes: 0, tried: false },
    properties: { ready: false, waiting: [], closes: 1, tried: false },
  };
  /** The canvas in front: the last one active that is still seen. */
  #front: Canvas | undefined;

  constructor(extension: vscode.Uri, memory: vscode.Memento) {
    this.#extension = extension;
    this.#memory = memory;
  }

  /** The two views and their commands, as VS Code is told of them. */
  registered(): vscode.Disposable[] {
    return sides.flatMap((side) => [
      vscode.window.registerWebviewViewProvider(
        `xmip.${side}`,
        {
          resolveWebviewView: (view) => {
            this.#resolved(side, view);
          },
        },
        { webviewOptions: { retainContextWhenHidden: true } },
      ),
      vscode.commands.registerCommand(`xmip.toggle.${side}`, () => this.#toggle(side)),
    ]);
  }

  /**
   * `panel` joined to the two, `received` taking what they send it. The
   * answer hears a message of the canvas first, and says whether it was for them.
   */
  joined(
    panel: vscode.WebviewPanel,
    received: (message: unknown) => void,
  ): (message: unknown) => boolean {
    const canvas: Canvas = {
      panel,
      received,
      told: { toolbox: new Map(), properties: new Map() },
    };
    panel.onDidChangeViewState(() => {
      if (panel.active) this.#bring(canvas);
      else if (!panel.visible) this.#gone(canvas);
    });
    panel.onDidDispose(() => {
      this.#gone(canvas);
    });
    if (panel.active) this.#bring(canvas);
    if (this.#memory.get(shownOnce) !== true) void this.#first();
    return (message) => this.#heard(canvas, message);
  }

  /** Both brought out, the first time a designer opens in a workspace. */
  async #first(): Promise<void> {
    await this.#memory.update(shownOnce, true);
    for (const side of sides) await this.#show(side, true);
  }

  async #show(side: Side, preserveFocus: boolean): Promise<void> {
    await vscode.commands.executeCommand(`xmip.${side}.focus`, { preserveFocus });
  }

  /** `side` brought out with the keyboard, and then told `message`. */
  async #reached(side: Side, message: unknown): Promise<void> {
    const dock = this.#docks[side];
    dock.waiting = [message];
    await this.#show(side, false);
    if (dock.ready) this.#flush(dock);
  }

  /** What waited for the page to listen, told. */
  #flush(dock: Dock): void {
    for (const waited of dock.waiting.splice(0)) void dock.view?.webview.postMessage(waited);
  }

  /**
   * `side` brought out, or the place it stands in closed. One press closes one
   * place: VS Code says that a view is gone only after it has closed it, so a
   * view still there at the next press stands elsewhere, and that is closed.
   */
  async #toggle(side: Side): Promise<void> {
    const dock = this.#docks[side];
    if (dock.view?.visible !== true) return this.#show(side, true);
    if (dock.tried) dock.closes = (dock.closes + 1) % closing.length;
    dock.tried = true;
    await vscode.commands.executeCommand(closing[dock.closes] ?? closing[0]);
  }

  #resolved(side: Side, view: vscode.WebviewView): void {
    const dock = this.#docks[side];
    dock.view = view;
    dock.ready = false;
    view.webview.onDidReceiveMessage((message: FromSide) => {
      if (message.type === "ready") {
        dock.ready = true;
        this.#replay(side);
        this.#flush(dock);
      } else if (message.type === "front") this.#front?.panel.reveal(undefined, false);
      else if (message.type === "canvas") {
        void this.#front?.panel.webview.postMessage(message.message);
      } else this.#front?.received(message);
    });
    view.onDidChangeVisibility(() => {
      dock.tried = false;
    });
    view.onDidDispose(() => {
      if (dock.view !== view) return;
      dock.view = undefined;
      dock.ready = false;
    });
    write(this.#extension, view.webview, pages[side]);
  }

  #bring(canvas: Canvas): void {
    if (this.#front === canvas) return;
    this.#front = canvas;
    for (const side of sides) this.#replay(side);
  }

  #gone(canvas: Canvas): void {
    if (this.#front !== canvas) return;
    this.#front = undefined;
    for (const side of sides) this.#replay(side);
  }

  /** What the canvas in front last told `side`, told again. */
  #replay(side: Side): void {
    const { view, ready } = this.#docks[side];
    if (view === undefined || !ready) return;
    const told = [...this.#front?.told[side].values() ?? []];
    for (const message of told.length === 0 ? [nothing] : told) {
      void view.webview.postMessage(message);
    }
  }

  #heard(canvas: Canvas, heard: unknown): boolean {
    const type = typed(heard);
    if (type !== "docked" && type !== "toggle" && type !== "front") return false;
    const message = heard as FromCanvas;
    if (message.type === "toggle") void this.#toggle(message.side);
    else if (message.type === "front") canvas.panel.reveal(undefined, false);
    else {
      const told = canvas.told[message.side];
      if (message.kept === "anew") told.clear();
      if (message.kept !== "once") told.set(message.message.type, message.message);
      if (this.#front !== canvas) return true;
      const dock = this.#docks[message.side];
      if (message.kept === "once" && message.show === true) {
        void this.#reached(message.side, message.message);
        return true;
      }
      // What is kept is told as its page listens.
      if (dock.ready) void dock.view?.webview.postMessage(message.message);
      if (message.show === true) void this.#show(message.side, true);
    }
    return true;
  }
}
