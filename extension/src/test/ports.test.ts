// The ports of a Work Process whose drawing is open in its own editor: the
// cluster design found beside it or above it, a gesture made to that design
// and undone with the drawing's own steps.

import "./hooks.js";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { memory, panel, posted, ScriptedClient, send, settled } from "./carrier.js";
import { applied, documents, files, opened, scripted, Uri } from "./vscode.js";

const { ProcessDesigner } = await import("../process.js");
const { Docked } = await import("../docked.js");
const docked = new Docked(
  { path: "/extension" } as unknown as vscode.Uri,
  memory as unknown as vscode.Memento,
);

const design = "/work/cluster.xmip";
const kept = "/work/cluster.canvas.toml";
const drawing = "/work/flows/a.bpmn";
const held = { receives: [], publishes: [] };
const insert = {
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
  newText: "# ",
};

/** A server that finds the drawing in `where` alone, and answers a gesture with `made`. */
function server(where: string, made: object): ScriptedClient {
  return new ScriptedClient({
    "xmip/process": { process: "Approve" },
    "xmip/ports": (asked: { text: string }) =>
      asked.text === "a slice"
        ? { refused: "no cluster" }
        : { ports: asked.text.includes(where) ? held : null },
    "xmip/gesture": made,
  });
}

async function designer(client: ScriptedClient): Promise<ScriptedClient> {
  const made = new ProcessDesigner(
    { path: "/extension" } as unknown as vscode.Uri,
    () => client as unknown as LanguageClient,
    docked,
  );
  const document = documents.get(drawing);
  made.resolveCustomTextEditor(
    document as unknown as vscode.TextDocument,
    panel as unknown as vscode.WebviewPanel,
  );
  send({ type: "ready" });
  await settled();
  return client;
}

const document = {
  uri: Uri.joinPath({ path: drawing }),
  version: 1,
  getText: () => "<bpmn/>",
};

beforeEach(() => {
  posted.length = applied.length = 0;
  files.clear();
  documents.clear();
  documents.set(drawing, document);
  document.version = 1;
  opened.folder = "/work";
  files.set("/work/flows/other.xmip", "a slice");
  files.set("/outside.xmip", "mine");
});

void test("the design is found above the drawing, and none outside the workspace", async () => {
  files.set(design, "mine");
  const client = await designer(server("mine", {}));
  const asked = client.asked.filter((one) => one.method === "xmip/ports");
  assert.deepEqual(asked.map((one) => one.params["of"]), [
    { file: "a.bpmn", process: "Approve" },
    { file: "flows/a.bpmn", process: "Approve" },
  ]);
  assert.deepEqual(posted.at(-1), { type: "ports", answer: held, version: 1, design });

  files.delete(design);
  posted.length = 0;
  send({ type: "ready" });
  await settled();
  assert.deepEqual(posted.at(-1), { type: "ports", version: 2 });
});

void test("what is done to a port is made to the design, and undone with the drawing", async () => {
  files.set(design, "mine");
  files.set(kept, "one");
  const done = { selected: ["s"], places: "two", edit: insert };
  const client = await designer(server("mine", done));
  send({ type: "gesture", gesture: { port: {} }, version: 1 });
  await settled();
  assert.equal(client.asked.find((one) => one.method === "xmip/gesture")?.params["places"], "one");
  assert.equal(files.get(design), "# mine", "saved as it is made");
  assert.equal(files.get(kept), "two");
  assert.ok(posted.some((one) => JSON.stringify(one).includes("gestured")));

  const change = { document, contentChanges: [{}] };
  scripted.changed?.(change);
  await settled();
  scripted.changed?.({ ...change, reason: 1 });
  await settled();
  assert.deepEqual([files.get(design), files.get(kept)], ["mine", "one"]);
  scripted.changed?.({ ...change, reason: 2 });
  await settled();
  assert.deepEqual([files.get(design), files.get(kept)], ["# mine", "two"]);
});

void test("a port changed at a design that is another now is refused", async () => {
  files.set(design, "mine");
  await designer(server("mine", { selected: [], edit: insert }));
  posted.length = 0;
  send({ type: "gesture", gesture: { port: {} }, version: 0 });
  await settled();
  assert.deepEqual(posted, [
    { type: "refused", reason: "The cluster design changed. Retry the edit." },
  ]);
  assert.equal(files.get(design), "mine");
});
