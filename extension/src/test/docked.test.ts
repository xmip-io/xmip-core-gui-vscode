// The Toolbox and the Properties as VS Code docks them: what a canvas tells
// them reaches the view that shows it, now or once it is shown, and what is
// done in them reaches the canvas in front and no other.

import "./hooks.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import type * as vscode from "vscode";
import { memory, settled } from "./carrier.js";
import { commandsRegistered, editorsRegistered, executed, scripted } from "./vscode.js";

const { Docked } = await import("../docked.js");

/** A webview that keeps what is posted to it, and what listens to it. */
function webview() {
  const posted: unknown[] = [];
  let listening: ((message: unknown) => void) | undefined;
  return {
    posted,
    options: {},
    html: "",
    cspSource: "vscode-resource:",
    asWebviewUri: (at: { readonly path: string }) => ({ toString: () => `webview:${at.path}` }),
    onDidReceiveMessage: (listener: (message: unknown) => void) => {
      listening = listener;
      return { dispose(): void {} };
    },
    postMessage: (message: unknown) => {
      posted.push(message);
      return Promise.resolve(true);
    },
    say: (message: unknown) => listening?.(message),
  };
}

/** A designer's panel, brought in front or hidden. */
function panel() {
  let turned = (): void => {};
  const made = {
    webview: webview(),
    active: true,
    visible: true,
    revealed: 0,
    onDidDispose: () => ({ dispose(): void {} }),
    onDidChangeViewState: (listener: () => void) => {
      turned = listener;
      return { dispose(): void {} };
    },
    reveal: () => {
      made.revealed += 1;
    },
    turn: (active: boolean, visible: boolean) => {
      made.active = active;
      made.visible = visible;
      turned();
    },
  };
  return made;
}

/** One of the two views, shown by VS Code. */
function shown(side: "toolbox" | "properties") {
  let turned = (): void => {};
  const view = {
    webview: webview(),
    visible: true,
    onDidDispose: () => ({ dispose(): void {} }),
    onDidChangeVisibility: (listener: () => void) => {
      turned = listener;
      return { dispose(): void {} };
    },
    turn: (visible: boolean) => {
      view.visible = visible;
      turned();
    },
  };
  const provider = editorsRegistered.get(`xmip.${side}`) as {
    resolveWebviewView(view: unknown): void;
  };
  provider.resolveWebviewView(view);
  return view;
}

/** `view` standing where `command` closes. */
function closes(command: string, view: ReturnType<typeof shown>): void {
  scripted.executed = (one) => {
    if (one === command) view.turn(false);
  };
}

function docked() {
  executed.length = 0;
  memory.held.set("xmip.docked", true);
  const made = new Docked(
    { path: "/extension" } as unknown as vscode.Uri,
    memory as unknown as vscode.Memento,
  );
  made.registered();
  return {
    join: (one: ReturnType<typeof panel>, received: (message: unknown) => void = () => {}) =>
      made.joined(one as unknown as vscode.WebviewPanel, received),
  };
}

const tells = (message: object, kept = "anew", show = false) => ({
  type: "docked",
  side: "properties",
  kept,
  show,
  message,
});

void test("each view is a page of its own, by nonce and nothing inline", () => {
  docked();
  for (const [side, script] of [["toolbox", "toolboxes"], ["properties", "inspection"]] as const) {
    const { html } = shown(side).webview;
    assert.ok(html.includes(`src="webview:/extension/out/webview/${script}.js"`), side);
    assert.match(html, /<body class="themed docked">/);
    assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html, /<script(?![^>]*src=)/);
  }
});

void test("a view shown later is told what the canvas keeps, and nothing older", () => {
  const heard = docked().join(panel());
  heard(tells({ type: "design", version: 1 }));
  heard(tells({ type: "chosen", selected: ["a"] }, "more"));
  heard(tells({ type: "design", version: 2 }));
  heard(tells({ type: "chosen", selected: ["b"] }, "more"));
  heard(tells({ type: "invalidate" }, "once"));

  const { webview } = shown("properties");
  assert.deepEqual(webview.posted, [], "a page is told nothing before it listens");
  webview.say({ type: "ready" });
  assert.deepEqual(webview.posted, [
    { type: "design", version: 2 },
    { type: "chosen", selected: ["b"] },
  ]);
});

void test("the properties brought out by the canvas are told where to go once they listen", () => {
  const heard = docked().join(panel());
  heard(tells({ type: "design" }));
  heard(tells({ type: "reach" }, "once", true));
  assert.deepEqual(executed.at(-1), ["xmip.properties.focus", { preserveFocus: false }]);

  const { webview } = shown("properties");
  webview.say({ type: "ready" });
  assert.deepEqual(webview.posted, [{ type: "design" }, { type: "reach" }]);
});

void test("the two follow the canvas in front, and a canvas behind it is not heard", () => {
  const { join } = docked();
  const [one, two] = [panel(), panel()];
  const first = join(one);
  first(tells({ type: "design", of: "one" }));
  const second = join(two);
  second(tells({ type: "diagram", of: "two" }));
  const { webview } = shown("properties");
  webview.say({ type: "ready" });
  assert.deepEqual(webview.posted, [{ type: "diagram", of: "two" }]);

  webview.posted.length = 0;
  first(tells({ type: "design", of: "one", version: 2 }));
  assert.deepEqual(webview.posted, []);
  one.turn(true, true);
  assert.deepEqual(webview.posted, [{ type: "design", of: "one", version: 2 }]);

  // A text beside it takes the keyboard and leaves the canvas in front.
  webview.posted.length = 0;
  one.turn(false, true);
  assert.deepEqual(webview.posted, []);
  one.turn(false, false);
  assert.deepEqual(webview.posted, [{ type: "nothing" }]);
});

void test("what is done in a view reaches the canvas in front, an edit as its own", () => {
  const one = panel();
  const edits: unknown[] = [];
  docked().join(one, (message) => edits.push(message));
  const { webview } = shown("toolbox");
  webview.say({ type: "canvas", message: { type: "held" } });
  assert.deepEqual(one.webview.posted, [{ type: "held" }]);
  webview.say({ type: "gesture", gesture: "arrange", version: 3 });
  assert.deepEqual(edits, [{ type: "gesture", gesture: "arrange", version: 3 }]);
  webview.say({ type: "front" });
  assert.equal(one.revealed, 1);
});

void test("only what is for the two is kept from the designer", () => {
  const heard = docked().join(panel());
  assert.equal(heard({ type: "ready", shown: "design" }), false);
  assert.equal(heard({ type: "front" }), true);
  assert.equal(heard(tells({ type: "design" })), true);
});

void test("a view is hidden where it is seen, and brought out where it is not", async () => {
  docked();
  const toggle = commandsRegistered.get("xmip.toggle.toolbox");
  await toggle?.();
  assert.deepEqual(executed.at(-1), ["xmip.toolbox.focus", { preserveFocus: true }]);
  // Moved by the developer to the panel: each press closes one place and no
  // more, and the place it was found in is the first the next time.
  const view = shown("toolbox");
  closes("workbench.action.closePanel", view);
  executed.length = 0;
  for (let press = 0; press < 3; press += 1) await toggle?.();
  assert.deepEqual(executed.flat(), [
    "workbench.action.closeSidebar",
    "workbench.action.closeAuxiliaryBar",
    "workbench.action.closePanel",
  ]);
  view.turn(true);
  executed.length = 0;
  await toggle?.();
  assert.deepEqual(executed.flat(), ["workbench.action.closePanel"]);
  scripted.executed = undefined;
});

void test("the first designer of a workspace brings both out, and no later one does", async () => {
  const { join } = docked();
  memory.held.clear();
  join(panel());
  await settled();
  assert.deepEqual(executed.map(([command]) => command), [
    "xmip.toolbox.focus",
    "xmip.properties.focus",
  ]);
  join(panel());
  await settled();
  assert.equal(executed.length, 2);
});
