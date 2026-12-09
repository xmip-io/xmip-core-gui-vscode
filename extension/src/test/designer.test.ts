// The cluster designer's carrier, tested the way the shell is: in plain node,
// offline, with the `vscode` API replaced by recording stubs and the language
// client by one that answers from a script. What is tested is only what the
// carrier does (pass the webview's messages to xmip-lsp, post the answers
// back, apply the text edit the server returns) and nothing the server or
// the runtime decides.

import "./hooks.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import type * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { panel, posted, ScriptedClient, send, settled, webview } from "./carrier.js";
import { applied, scripted } from "./vscode.js";

const { ClusterDesigner } = await import("../designer.js");

const document = {
  uri: { toString: () => "file:///cluster/cluster.xmip" },
  version: 1,
  getText: () => "[service]\nname = \"xmip\"\n",
};

/** The designer opened over `document`, its client `client`. */
function designer(client: ScriptedClient | undefined): void {
  const made = new ClusterDesigner(
    { path: "/extension" } as unknown as vscode.Uri,
    () => client as unknown as LanguageClient | undefined,
  );
  made.resolveCustomTextEditor(
    document as unknown as vscode.TextDocument,
    panel as unknown as vscode.WebviewPanel,
  );
}

void test("the page loads one script by nonce and one stylesheet, nothing inline", () => {
  designer(new ScriptedClient({}));

  assert.match(webview.html, /script-src 'nonce-[^']+' vscode-resource:;/);
  assert.match(
    webview.html,
    /<script type="module" nonce="[^"]+" src="webview:\/extension\/out\/webview\/designer\.js">/,
  );
  assert.match(webview.html, /href="webview:\/extension\/media\/designer\.css"/);
  assert.doesNotMatch(webview.html, /<script(?![^>]*src=)/);
});

void test("the page reaches nothing online: only the extension's own resources", () => {
  designer(new ScriptedClient({}));

  // ADR-0014, amendment 2026-10-22: nothing the extension runs is fetched.
  assert.match(webview.html, /default-src 'none'/);
  assert.doesNotMatch(webview.html, /(src|href)="https?:/);
  assert.doesNotMatch(webview.html, /https?:\/\/(?!www\.w3\.org)/);
});

void test("ready asks for the views of the text as it is and posts them", async () => {
  posted.length = 0;
  const views = { cluster: "", views: [{ kind: "cluster", entries: [] }] };
  const client = new ScriptedClient({ "xmip/views": views });
  designer(client);

  send({ type: "ready" });
  await settled();

  assert.equal(client.asked[0]?.method, "xmip/views");
  assert.equal(client.asked[0]?.params["text"], document.getText());
  // The file as the editor names it, for the cluster's tooltip.
  assert.equal(client.asked[0]?.params["file"], "file:///cluster/cluster.xmip");
  assert.deepEqual(posted, [{ type: "views", answer: views }]);
});

void test("an edit is the server's text edit, applied to the document", async () => {
  applied.length = 0;
  const edit = {
    application: { application: "Orders", edit: { "add-send-port": { name: "Billing" } } },
  };
  const answer = {
    range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } },
    newText: "\n[[xmip_applications.send_ports]]\nname = \"Billing\"\n",
  };
  const client = new ScriptedClient({ "xmip/edit": answer });
  designer(client);

  send({ type: "edit", edit });
  await settled();

  assert.deepEqual(client.asked[0]?.params["edit"], edit);
  assert.deepEqual(applied, [
    { uri: "file:///cluster/cluster.xmip", range: [2, 0, 2, 0], text: answer.newText },
  ]);
});

void test("the server's refusal is posted to the webview and nothing is applied", async () => {
  posted.length = 0;
  applied.length = 0;
  const client = new ScriptedClient({
    "xmip/edit": { refused: "the Application has no Subscription 'invoices'" },
  });
  designer(client);

  send({ type: "edit", edit: { connect: { subscription: "invoices", target: "x" } } });
  await settled();

  assert.deepEqual(posted, [
    { type: "refused", reason: "the Application has no Subscription 'invoices'" },
  ]);
  assert.deepEqual(applied, []);
});

void test("a request that fails on its way is posted as refused too", async () => {
  posted.length = 0;
  const client = new ScriptedClient({ "xmip/views": new Error("the connection is closed") });
  designer(client);

  send({ type: "ready" });
  await settled();

  assert.deepEqual(posted, [{ type: "refused", reason: "the connection is closed" }]);
});

void test("a filter's rows go to the server for their text, and text for its rows", async () => {
  posted.length = 0;
  const client = new ScriptedClient({
    "xmip/filterText": { text: "true" },
    "xmip/filterStructure": { shape: "group", join: "and", parts: [] },
  });
  designer(client);

  send({ type: "filterText", structure: { shape: "group", join: "and", parts: [] } });
  send({ type: "filterStructure", filter: "true" });
  await settled();

  assert.deepEqual(
    client.asked.map((asked) => asked.method),
    ["xmip/filterText", "xmip/filterStructure"],
  );
  assert.deepEqual(posted, [
    { type: "filterText", answer: { text: "true" } },
    { type: "filterStructure", answer: { shape: "group", join: "and", parts: [] } },
  ]);
});

void test("a change made in the text editor draws the views again", async () => {
  posted.length = 0;
  const client = new ScriptedClient({ "xmip/views": { cluster: "" } });
  designer(client);

  scripted.changed?.({ document: { uri: { toString: () => "file:///elsewhere.xmip" } } });
  scripted.changed?.({ document });
  await settled();

  assert.equal(client.asked.length, 1, "only its own document");
  assert.deepEqual(posted, [{ type: "views", answer: { cluster: "" } }]);
});

void test("without a running server the webview is told so", async () => {
  posted.length = 0;
  designer(undefined);

  send({ type: "ready" });
  await settled();

  assert.deepEqual(posted, [{ type: "refused", reason: "xmip-lsp is not running." }]);
});
