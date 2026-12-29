// What the canvas does beside the design's text, as the cluster designer
// carries it: a move as a step VS Code undoes with the text's, and a Work
// Process opened in place, its drawing found, begun, chosen and changed.

import "./hooks.js";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { memory, panel, posted, ScriptedClient, send, settled } from "./carrier.js";
import { applied, documents, files, picked, scripted, Uri } from "./vscode.js";

const { ClusterDesigner } = await import("../designer.js");
const { Docked } = await import("../docked.js");
const docked = new Docked(
  { path: "/extension" } as unknown as vscode.Uri,
  memory as unknown as vscode.Memento,
);

const design = "/cluster/cluster.xmip";
const kept = "/cluster/cluster.canvas.toml";
let text = "";
const document = {
  uri: { ...Uri.file(design), with: (at: { path: string }) => Uri.joinPath(at) },
  version: 1,
  isUntitled: false,
  getText: () => text,
};

function designer(client: ScriptedClient): ScriptedClient {
  const made = new ClusterDesigner(
    { path: "/extension" } as unknown as vscode.Uri,
    () => client as unknown as LanguageClient,
    docked,
  );
  made.resolveCustomTextEditor(
    document as unknown as vscode.TextDocument,
    panel as unknown as vscode.WebviewPanel,
  );
  return client;
}

/** The document changed to `now`: a step, or one undone (1) or redone (2). */
async function changed(now: string, reason?: number): Promise<void> {
  text = now;
  document.version += 1;
  const change = { document, contentChanges: [{}] };
  scripted.changed?.(reason === undefined ? change : { ...change, reason });
  await settled();
}

beforeEach(() => {
  text = "[service]\n";
  document.version = 1;
  posted.length = applied.length = 0;
  files.clear();
  documents.clear();
  delete picked.path;
});

const views = { views: [] };
const moving = { "xmip/views": views, "xmip/gesture": { selected: [], places: "two" } };

void test("a move is a step of the text's own, undone and redone in its turn", async () => {
  files.set(kept, "one");
  designer(new ScriptedClient(moving));
  send({ type: "gesture", version: 1, gesture: "arrange" });
  await settled();
  const same = { uri: `file://${design}`, range: [0, 0, 0, 1], text: "[" };
  assert.deepEqual(applied, [same], "an edit that changes nothing");
  await changed(text);
  assert.equal(files.get(kept), "two");

  await changed("x[service]\n");
  await changed("[service]\n", 1);
  assert.equal(files.get(kept), "two", "the text's step first");
  await changed(text, 1);
  assert.equal(files.get(kept), "one");
  await changed(text, 1);
  assert.equal(files.get(kept), "one", "nothing earlier to take back");
  await changed(text, 2);
  assert.equal(files.get(kept), "two");
});

void test("a gesture made while a move is told of is taken, one on an older text not", async () => {
  const client = designer(new ScriptedClient(moving));
  await changed(text);
  send({ type: "gesture", version: 1, gesture: "arrange" });
  await settled();
  assert.ok(client.asked.some((one) => one.method === "xmip/gesture"));
  await changed("other");
  posted.length = 0;
  send({ type: "gesture", version: 2, gesture: "arrange" });
  await settled();
  assert.deepEqual(posted, [{ type: "refused", reason: "Text changed. Retry the edit." }]);
});

/** The ports the server answers. */
const held = { receives: ["one"], publishes: [] };

/** A server that says each drawing's process is what its text says. */
const drawing = new Map<string, unknown>(Object.entries({
  "xmip/views": views,
  "xmip/process": (asked: { text: string }) =>
    asked.text === "no design" ? { refused: "no root element" } : { process: asked.text },
  "xmip/processEdit": {
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
    newText: "New ",
  },
  "xmip/gesture": { selected: ["a"], places: "drawn" },
  "xmip/ports": { ports: held },
}));
const server = () => new ScriptedClient(Object.fromEntries(drawing));
const approval = { id: "a", name: "Approval", unit: "Approve" };

void test("a Work Process opens the drawing its unit is compiled from, and changes it", async () => {
  files.set("/cluster/a.bpmn", "no design");
  files.set("/cluster/flows/z.bpmn", "Approve");
  files.set("/elsewhere/b.bpmn", "Approve");
  designer(server());
  send({ type: "open", of: approval });
  await settled();
  assert.deepEqual(posted, [
    { type: "opened", id: "a", file: "/cluster/flows/z.bpmn" },
    { type: "diagram", answer: { process: "Approve" } },
    { type: "ports", answer: held, version: 1 },
  ]);

  send({ type: "process", edit: { edit: "remove", id: "S" } });
  await settled();
  assert.equal(files.get("/cluster/flows/z.bpmn"), "New Approve", "saved as it is made");
  await changed(text);
  await changed(text, 1);
  assert.equal(files.get("/cluster/flows/z.bpmn"), "Approve", "the design's Undo takes it back");
  await changed(text, 2);
  assert.equal(files.get("/cluster/flows/z.bpmn"), "New Approve");

  send({ type: "leave" });
  await settled();
  posted.length = 0;
  send({ type: "process", edit: {} });
  await settled();
  assert.deepEqual(posted, [], "nothing is open to change");
});

void test("the file the canvas names is opened first, and one that is gone is not", async () => {
  files.set("/cluster/other.bpmn", "Other");
  files.set("/cluster/z.bpmn", "Approve");
  designer(server());
  send({ type: "open", of: { ...approval, drawing: "other.bpmn" } });
  await settled();
  assert.deepEqual(posted[0], { type: "opened", id: "a", file: "/cluster/other.bpmn" });
  posted.length = 0;
  send({ type: "open", of: { ...approval, drawing: "gone.bpmn" } });
  await settled();
  assert.deepEqual(posted[0], { type: "opened", id: "a", file: "/cluster/z.bpmn" });
});

void test("one with no drawing says so, and is drawn in a file that takes no other's place", async () => {
  files.set("/cluster/a b.bpmn", "Other");
  const client = designer(server());
  const one = { id: "a", name: "../a: b" };
  send({ type: "open", of: one });
  await settled();
  assert.deepEqual(posted, [{ type: "opened", id: "a" }]);
  send({ type: "begin", of: one, version: 1 });
  await settled();
  assert.equal(files.get("/cluster/a b.bpmn"), "Other");
  assert.equal(files.get("/cluster/a b 2.bpmn"), "New ");
  const draws = client.asked.filter((asked) => asked.method === "xmip/gesture");
  assert.deepEqual(draws[0]?.params["gesture"], { draw: { id: "a", file: "a b 2.bpmn" } });
  assert.equal(files.get(kept), "drawn");
});

void test("a drawing chosen elsewhere is refused, and one beneath the design taken", async () => {
  files.set("/cluster/flows/b.bpmn", "Other");
  const client = designer(server());
  picked.path = "/elsewhere/b.bpmn";
  send({ type: "choose", of: approval, version: 1 });
  await settled();
  assert.match(JSON.stringify(posted), /beside the design/);
  picked.path = "/cluster/flows/b.bpmn";
  send({ type: "choose", of: approval, version: 1 });
  await settled();
  const draws = client.asked.filter((asked) => asked.method === "xmip/gesture");
  assert.deepEqual(draws.map((one) => one.params["gesture"]), [
    { draw: { id: "a", file: "flows/b.bpmn" } },
  ]);
});

void test("the ports of the one that is open follow the design, and end with it", async () => {
  files.set("/cluster/z.bpmn", "Approve");
  const client = designer(server());
  send({ type: "open", of: approval });
  await settled();
  const ports = () => client.asked.filter((one) => one.method === "xmip/ports");
  assert.deepEqual(ports().map((one) => one.params["of"]), [{ id: "a" }]);
  posted.length = 0;
  await changed("[other]\n");
  assert.deepEqual(posted.at(-1), { type: "ports", answer: held, version: 2 });
  send({ type: "leave" });
  await changed("[another]\n");
  assert.equal(ports().length, 2);
});
