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
import { applied, diagnostics, openedDocuments, scripted } from "./vscode.js";

const { ClusterDesigner } = await import("../designer.js");

const document = {
  uri: { toString: () => "file:///cluster/cluster.xmip" },
  version: 1,
  lineCount: 2,
  lineAt: (line: number) => ({ range: { line } }),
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
  assert.deepEqual(posted, [
    { type: "views", version: 1, answer: views },
    { type: "issues", issues: [] },
  ]);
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

  send({ type: "edit", version: 1, edit });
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

  send({ type: "edit", version: 1, edit: { connect: { subscription: "invoices", target: "x" } } });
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

  scripted.changed?.({
    contentChanges: [{}],
    document: { uri: { toString: () => "file:///elsewhere.xmip" } },
  });
  scripted.changed?.({ document, contentChanges: [{}] });
  scripted.changed?.({ document, contentChanges: [] });
  await settled();

  assert.equal(client.asked.length, 1, "only its own document");
  assert.deepEqual(posted, [
    { type: "invalidate" },
    { type: "views", version: 1, answer: { cluster: "" } },
    { type: "issues", issues: [] },
  ]);
});

void test("without a running server the webview is told so", async () => {
  posted.length = 0;
  designer(undefined);

  send({ type: "ready" });
  await settled();

  assert.deepEqual(posted, [
    { type: "refused", reason: "xmip-lsp is not running." },
    { type: "issues", issues: [] },
  ]);
});

void test("the canvas reports warnings and errors from the same document", async () => {
  posted.length = 0;
  diagnostics.push(...[0, 1, 2].map((severity) => ({
    severity,
    message: "Unresolved",
    range: { start: { line: 4 } },
  })));
  designer(new ScriptedClient({ "xmip/views": { views: [] } }));
  send({ type: "ready" });
  await settled();
  diagnostics.length = 0;
  assert.deepEqual(posted.at(-1), {
    type: "issues",
    issues: [
      { line: 4, error: true, message: "Unresolved" },
      { line: 4, error: false, message: "Unresolved" },
    ],
  });
});

void test("an old canvas cannot change a newer document", async () => {
  posted.length = 0;
  const client = new ScriptedClient({});
  designer(client);
  send({ type: "edit", version: 0, edit: {} });
  await settled();
  assert.equal(client.asked.length, 0);
  assert.deepEqual(posted, [{ type: "refused", reason: "Text changed. Retry the edit." }]);
});

void test("a diagnostic opens the same document beside the canvas", async () => {
  designer(new ScriptedClient({}));
  send({ type: "text", line: 1 });
  await settled();
  assert.deepEqual(openedDocuments.at(-1), {
    document,
    options: { viewColumn: 2, selection: { line: 1 } },
  });
});

void test("a late response never redraws an older revision", async () => {
  posted.length = 0;
  let finish: (value: object) => void = () => {};
  const old = new Promise<object>((resolve) => {
    finish = resolve;
  });
  designer(new ScriptedClient({ "xmip/views": old }));
  send({ type: "ready" });
  document.version = 2;
  finish({ views: [] });
  await settled();
  document.version = 1;
  assert.deepEqual(posted, [{ type: "issues", issues: [] }]);
});

const { verification } = await import("../verification.js");
const { workspace } = await import("./vscode.js");
const resource = {
  holder: ["nodes", "A", "transformations", "T"],
  key: ["module"],
  name: "Shared",
  names: "Module",
};
const verify = { type: "verify", id: 0, version: 1 };

void test("only the current LSP reference can request verification in a trusted workspace", async () => {
  posted.length = 0;
  designer(
    new ScriptedClient({ "xmip/views": { references: [{ ...resource, choices: ["other"] }] } }),
  );
  send({ type: "ready" });
  await settled();
  let calls = 0;
  const registration = verification.registerResourceCheck("Module", async (doc, ref) => {
    calls++;
    assert.equal(doc.uri.toString(), document.uri.toString());
    assert.deepEqual(ref, resource);
    return { passed: true, against: "mockup" };
  });
  try {
    send({ ...verify, id: 1 });
    send({ ...verify, version: 0 });
    workspace.isTrusted = false;
    send(verify);
    await settled();
    assert.equal(calls, 0);
    assert.match(JSON.stringify(posted.at(-1)), /trusted workspace/);
    workspace.isTrusted = true;
    send({ ...verify, name: "fake", status: "actual" });
    await settled();
    assert.equal(calls, 1);
    assert.deepEqual(posted.at(-1), {
      ...verify,
      type: "verification",
      status: "mockup",
      reason: "",
    });
  } finally {
    registration.dispose();
    workspace.isTrusted = true;
  }
  send(verify);
  await settled();
  assert.match(JSON.stringify(posted.at(-1)), /Set the verification CLI and profile/);
});

void test("a failed check supersedes success and late checks cannot repaint edited resources", async () => {
  designer(new ScriptedClient({ "xmip/views": { references: [resource] } }));
  send({ type: "ready" });
  await settled();
  let done = () => {};
  const wait = new Promise<void>((resolve) => {
    done = resolve;
  });
  let calls = 0;
  const registration = verification.registerResourceCheck("Module", async () => {
    const attempt = ++calls;
    if (attempt === 2 || attempt === 4) await wait;
    return { passed: attempt !== 3, against: "actual" };
  });
  try {
    send(verify);
    await settled();
    assert.deepEqual(posted.at(-1), {
      ...verify,
      type: "verification",
      status: "actual",
      reason: "",
    });
    send(verify);
    send(verify);
    await settled();
    assert.match(JSON.stringify(posted.at(-1)), /pending/);
    send(verify);
    const count = posted.length;
    document.version = 2;
    done();
    await settled();
    assert.equal(posted.length, count);
  } finally {
    registration.dispose();
    document.version = 1;
  }
});

void test("a rejected filter never applies a temporary catch-all Subscription", async () => {
  posted.length = applied.length = 0;
  let calls = 0;
  const start = { line: 1, character: 0 };
  const client = new ScriptedClient({
    get "xmip/edit"() {
      if (++calls === 2) return { refused: "Invalid condition" };
      return { range: { start, end: start }, newText: "temporary\n" };
    },
  });
  designer(client);
  send({ type: "edit", version: 1, edit: { add: {} }, then: { filter: {} } });
  await settled();
  assert.equal(client.asked[1]?.params["text"], "[service]\ntemporary\nname = \"xmip\"\n");
  assert.deepEqual(applied, []);
  assert.deepEqual(posted, [{ type: "refused", reason: "Invalid condition" }]);
});

void test("a destination and filter become a single undoable document edit", async () => {
  posted.length = applied.length = 0;
  let calls = 0;
  const start = { line: 1, character: 0 };
  const client = new ScriptedClient({
    get "xmip/edit"() {
      if (++calls === 1) return { range: { start, end: start }, newText: "temporary\n" };
      return { range: { start, end: { line: 2, character: 0 } }, newText: "filtered\n" };
    },
  });
  designer(client);
  send({ type: "edit", version: 1, edit: { add: {} }, then: { filter: {} } });
  await settled();
  assert.deepEqual(applied, [{
    uri: "file:///cluster/cluster.xmip",
    range: [0, 0, 2, 0],
    text: "[service]\nfiltered\nname = \"xmip\"\n",
  }]);
});

void test("flow filter conversions return to the requesting editor", async () => {
  posted.length = 0;
  const answer = { shape: "group", join: "and", parts: [] };
  designer(new ScriptedClient({ "xmip/filterStructure": answer }));
  send({ type: "filterStructure", filter: "true", ticket: 19 });
  await settled();
  assert.deepEqual(posted, [{ type: "filterStructure", ticket: 19, answer }]);
});
