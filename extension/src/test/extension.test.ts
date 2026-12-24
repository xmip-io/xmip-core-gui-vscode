// The shell's test, in plain node and offline: no extension host, no VS Code
// download, no server process. The `vscode` API and the language client are
// served as recording stubs before the extension is loaded, so what is
// tested is exactly what the shell does (register its commands and start
// the server from the settings) and nothing the server does.

import "./hooks.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import type * as vscode from "vscode";
import { settled } from "./carrier.js";
import { clients } from "./languageclient.js";
import {
  commandsRegistered,
  editorsRegistered,
  executed,
  lm,
  messages,
  scripted,
  settings,
  workspace,
} from "./vscode.js";

const { activate, deactivate } = await import("../extension.js");

const subscriptions: { dispose(): void }[] = [];
const context = { subscriptions, extensionUri: { path: "/extension" } };

/** The command `name`, as the extension registered it. */
function command(name: string): (...given: unknown[]) => unknown {
  const registered = commandsRegistered.get(name);
  assert.ok(registered, `${name} is registered`);
  return registered;
}

void test("activation registers the command and starts the server from the settings", async () => {
  settings.set("server.path", "C:/xmip/target/debug/xmip-lsp.exe");
  settings.set("runtime.library", "C:/xmip/target/debug/xmip_core_operate.dll");

  await activate(context as unknown as vscode.ExtensionContext);

  for (
    const name of [
      "xmip.validate",
      "xmip.openDesigner",
      "xmip.preprocess",
      "xmip.exportIntegration",
      "xmip.importIntegration",
      "xmip.exportBindings",
      "xmip.openOperations",
      "xmip.add",
      "xmip.rename",
      "xmip.delete",
    ]
  ) {
    assert.ok(commandsRegistered.has(name), `${name} is registered`);
  }
  assert.ok(editorsRegistered.has("xmip.clusterDesigner"), "the cluster designer is registered");
  assert.ok(
    editorsRegistered.has("xmip.processDesigner"),
    "the Work Process designer is registered",
  );
  assert.equal(clients.length, 1);
  assert.equal(clients[0]?.id, "xmip");
  assert.equal(clients[0]?.server.command, "C:/xmip/target/debug/xmip-lsp.exe");
  assert.deepEqual(clients[0]?.server.args, [
    "--runtime",
    "C:/xmip/target/debug/xmip_core_operate.dll",
  ]);
  assert.equal(clients[0]?.started, 1);
  assert.deepEqual(clients[0]?.options.documentSelector, [{ scheme: "file", language: "xmip" }]);
  assert.ok(
    context.subscriptions.length >= 2,
    "the channel and the command are disposed with the extension",
  );
});

void test("deactivate disposes of the client; an empty runtime passes no flag", async () => {
  await deactivate();
  assert.equal(clients[0]?.disposed, 1);

  settings.set("runtime.library", "");
  await activate(context as unknown as vscode.ExtensionContext);

  assert.equal(clients.length, 2);
  assert.deepEqual(clients[1]?.server.args, []);
  await deactivate();
});

void test("server settings start it again; the Operations Web address does not", async () => {
  await activate(context as unknown as vscode.ExtensionContext);
  const before = clients.length;
  const changed = async (setting: string): Promise<void> => {
    scripted.configured?.({
      affectsConfiguration: (section) => setting === section || setting.startsWith(`${section}.`),
    });
    await settled();
  };

  await changed("xmip.operations.url");
  assert.equal(clients.length, before);

  await changed("xmip.server.path");
  assert.equal(clients.length, before + 1);
  assert.equal(clients[before - 1]?.disposed, 1);

  await changed("xmip.runtime.library");
  assert.equal(clients.length, before + 2);
  await deactivate();
});

void test("the command with no editor open says so instead of validating", async () => {
  await command("xmip.validate")();

  assert.deepEqual(messages, ["Xmip: open a node configuration first."]);
});

void test("the designer command with no editor open says so instead of opening", async () => {
  await command("xmip.openDesigner")();

  assert.equal(messages.at(-1), "Xmip: open cluster.xmip first.");
  assert.deepEqual(executed, []);
});

void test("Open Operations names the setting without an address and opens one", async () => {
  const open = command("xmip.openOperations");

  settings.set("operations.url", "");
  await open();
  assert.equal(
    messages.at(-1),
    "Xmip: set xmip.operations.url to the address Start-XmipOperationWeb serves.",
  );
  assert.deepEqual(executed, []);

  scripted.action = "Open Settings";
  await open();
  assert.deepEqual(executed.at(-1), ["workbench.action.openSettings", "xmip.operations.url"]);
  scripted.action = undefined;

  settings.set("operations.url", "https://127.0.0.1:5087");
  await open();
  assert.deepEqual(executed.at(-1), ["simpleBrowser.show", "https://127.0.0.1:5087"]);
});

void test("MCP is opt-in and uses the trusted CLI in either editor", () => {
  assert.deepEqual(lm.definitions(), []);
  settings.set("mcp.path", "relative/path");
  assert.deepEqual(lm.definitions(), []);
  settings.set("mcp.path", "/tools/xmip");
  assert.equal(lm.definitions()[0]?.command, "/tools/xmip");
  assert.deepEqual(lm.definitions()[0]?.args, ["mcp"]);
  workspace.isTrusted = false;
  assert.deepEqual(lm.definitions(), []);
  workspace.isTrusted = true;
  settings.delete("mcp.path");
});
