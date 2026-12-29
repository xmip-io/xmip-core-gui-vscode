// The Work Process designer's carrier, tested as the cluster designer's is:
// in plain node, offline, with the `vscode` API replaced by recording stubs
// and the language client by one that answers from a script. Only what the
// carrier does is tested (pass the webview's messages to xmip-lsp, post the
// answers back, apply the text edit the server returns, write the unit a
// compile answers), never what the server or the runtime decides.

import "./hooks.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import type * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { memory, panel, posted, ScriptedClient, send, settled, webview } from "./carrier.js";
import { applied, documents, scripted, Uri, written } from "./vscode.js";

const { ProcessDesigner } = await import("../process.js");
const { Docked } = await import("../docked.js");
const docked = new Docked(
  { path: "/extension" } as unknown as vscode.Uri,
  memory as unknown as vscode.Memento,
);

const document = {
  uri: Uri.joinPath({ path: "/designs" }, "orders.bpmn"),
  version: 1,
  getText: () => "<bpmn:definitions/>",
};
documents.set(document.uri.toString(), document);

/** The designer opened over `document`, its client `client`. */
function designer(client: ScriptedClient | undefined): void {
  const made = new ProcessDesigner(
    { path: "/extension" } as unknown as vscode.Uri,
    () => client as unknown as LanguageClient | undefined,
    docked,
  );
  made.resolveCustomTextEditor(
    document as unknown as vscode.TextDocument,
    panel as unknown as vscode.WebviewPanel,
  );
}

void test("the page loads the process script and stylesheet by nonce, nothing inline", () => {
  designer(new ScriptedClient({}));

  assert.match(webview.html, /src="webview:\/extension\/out\/webview\/process\.js"/);
  for (const style of ["out/webview/xmip", "media/process", "media/designer"]) {
    assert.ok(webview.html.includes(`href="webview:/extension/${style}.css"`), style);
  }
  assert.match(webview.html, /<body class="themed inside">/);
  assert.match(webview.html, /<title>Xmip Work Process designer<\/title>/);
  assert.doesNotMatch(webview.html, /<script(?![^>]*src=)/);
});

void test("ready asks for the design as drawn and posts it", async () => {
  posted.length = 0;
  const drawn = { process: "OrderApproval", nodes: [], flows: [], problems: [], kinds: [] };
  const client = new ScriptedClient({ "xmip/process": drawn });
  designer(client);

  send({ type: "ready" });
  await settled();

  assert.equal(client.asked[0]?.params["text"], document.getText());
  assert.deepEqual(posted, [
    { type: "diagram", answer: drawn },
    { type: "ports", version: 1 },
  ], "with no cluster design to find ports in");
});

void test("an edit is the server's text edit, applied to the design", async () => {
  applied.length = 0;
  const edit = { edit: "rename", id: "Check", name: "Vet" };
  const answer = {
    range: { start: { line: 4, character: 10 }, end: { line: 4, character: 15 } },
    newText: "Vet",
  };
  const client = new ScriptedClient({ "xmip/processEdit": answer });
  designer(client);

  send({ type: "process", edit });
  await settled();

  assert.deepEqual(client.asked[0]?.params["edit"], edit);
  assert.deepEqual(applied, [{ uri: "/designs/orders.bpmn", range: [4, 10, 4, 15], text: "Vet" }]);
});

void test("a compile writes each file of the unit beside the design", async () => {
  posted.length = 0;
  written.length = 0;
  scripted.input = "orders-flow";
  const compiled = {
    crate: "orders-flow",
    files: [
      { path: "Cargo.toml", text: "[package]" },
      { path: "src/lib.rs", text: "process::export_work_process!" },
      { path: "module.toml", text: "[[modules]]" },
    ],
  };
  const client = new ScriptedClient({ "xmip/processCompile": compiled });
  designer(client);

  send({ type: "compile" });
  await settled();

  assert.equal(client.asked[0]?.params["module"], "orders-flow");
  assert.equal(client.asked[0]?.params["design"], "orders.bpmn");
  assert.deepEqual(
    written.map((file) => [file.path, file.text]),
    [
      ["/designs/orders-flow/Cargo.toml", "[package]"],
      ["/designs/orders-flow/src/lib.rs", "process::export_work_process!"],
      ["/designs/orders-flow/module.toml", "[[modules]]"],
    ],
  );
  assert.deepEqual(posted, [{ type: "compiled", folder: "orders-flow" }]);
});

void test("a compile the developer cancels asks nothing of the server", async () => {
  scripted.input = undefined;
  const client = new ScriptedClient({});
  designer(client);

  send({ type: "compile" });
  await settled();

  assert.equal(client.asked.length, 0);
});

void test("a blank module name is the server's to refuse, and its refusal is posted", async () => {
  posted.length = 0;
  written.length = 0;
  scripted.input = "  ";
  const refusal = { refused: "a Work Process unit needs a module name" };
  const client = new ScriptedClient({ "xmip/processCompile": refusal });
  designer(client);

  send({ type: "compile" });
  await settled();

  assert.equal(client.asked[0]?.params["module"], "  ");
  assert.deepEqual(posted, [{ type: "refused", reason: refusal.refused }]);
  assert.deepEqual(written, []);
});

void test("a refused compile is posted and nothing is written", async () => {
  posted.length = 0;
  written.length = 0;
  scripted.input = "orders-flow";
  const client = new ScriptedClient({ "xmip/processCompile": { refused: "S: leads nowhere" } });
  designer(client);

  send({ type: "compile" });
  await settled();

  assert.deepEqual(posted, [{ type: "refused", reason: "S: leads nowhere" }]);
  assert.deepEqual(written, []);
});
