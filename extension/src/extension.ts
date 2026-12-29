// The shell of the VS Code extension, the developer's face of the
// configuration tool (ADR-0014, amendment 2026-09-10). It starts xmip-lsp,
// hands it the runtime's path, and shows what comes back. Nothing here
// validates anything: that is the server's, through the runtime's C ABI.
// The designer (ADR-0064, amendment 2026-10-03) is a view of the cluster's
// one cluster.xmip, registered here and carried in designer.ts; it holds no
// rule either. The Work Process designer (ADR-0066, amendment 2026-10-22)
// draws a .bpmn design and is carried in process.ts, ruleless too. The
// Toolbox and the Properties beside either are docked.ts's. The
// commands that create, rename and delete (commands.ts) ask what the server
// says to ask and run the server's command.
//
// This is the one place in the estate where TypeScript lives (the same
// amendment). Anything that could be done in the Rust server is done there.

import { isAbsolute } from "node:path";
import * as vscode from "vscode";
import {
  LanguageClient,
  type LanguageClientOptions,
  type ServerOptions,
} from "vscode-languageclient/node";
import { registerCommands } from "./commands.js";
import { ClusterDesigner, viewType } from "./designer.js";
import { Docked } from "./docked.js";
import { integrationCommands } from "./integration.js";
import { ProcessDesigner, processViewType } from "./process.js";
import { validate } from "./requests.js";
import { verification, type VerificationApi } from "./verification.js";

let client: LanguageClient | undefined;

/**
 * The settings the server is started with: a change to one starts it again.
 * The trace is read by the client itself, and the Operations Web address by
 * its command when it runs.
 */
const restarting: readonly string[] = ["xmip.server.path", "xmip.runtime.library"];

export async function activate(context: vscode.ExtensionContext): Promise<VerificationApi> {
  // A log channel: the language client writes its own trace to the channel it
  // is handed, and since vscode-languageclient 10 that is a LogOutputChannel.
  const output = vscode.window.createOutputChannel("Xmip", { log: true });
  const running = (): LanguageClient | undefined => client;

  const docked = new Docked(context.extensionUri, context.workspaceState);
  const designer = new ClusterDesigner(context.extensionUri, running, docked);
  context.subscriptions.push(
    output,
    vscode.lm.registerMcpServerDefinitionProvider("xmip.tools", {
      onDidChangeMcpServerDefinitions: (listener) =>
        vscode.workspace.onDidChangeConfiguration((change) => {
          if (change.affectsConfiguration("xmip.mcp.path")) listener();
        }),
      provideMcpServerDefinitions: () => {
        const path = vscode.workspace.getConfiguration("xmip").get("mcp.path", "").trim();
        if (!vscode.workspace.isTrusted || !isAbsolute(path)) return [];
        return [new vscode.McpStdioServerDefinition("Xmip", path, ["mcp"])];
      },
    }),
    vscode.commands.registerCommand("xmip.validate", () => validated(output)),
    vscode.commands.registerCommand("xmip.openDesigner", () => openDesigner()),
    vscode.commands.registerCommand("xmip.openOperations", () => openOperations()),
    ...docked.registered(),
    ...registerCommands(running),
    ...integrationCommands(running),
    vscode.window.registerCustomEditorProvider(viewType, designer),
    vscode.window.registerCustomEditorProvider(
      processViewType,
      new ProcessDesigner(context.extensionUri, running, docked),
    ),
    vscode.workspace.onDidChangeConfiguration((change) => {
      if (restarting.some((setting) => change.affectsConfiguration(setting))) {
        void start(output);
      }
    }),
  );

  await start(output);
  return verification;
}

/** The running client disposed, its server stopped with it. */
export async function deactivate(): Promise<void> {
  const stopping = client;
  client = undefined;
  await stopping?.dispose();
}

/** Start the server from the current settings; dispose of the one running first. */
async function start(output: vscode.LogOutputChannel): Promise<void> {
  await deactivate();

  const settings = vscode.workspace.getConfiguration("xmip");
  const command = settings.get<string>("server.path", "xmip-lsp");
  const runtime = settings.get<string>("runtime.library", "");

  const server: ServerOptions = {
    command,
    args: runtime === "" ? [] : ["--runtime", runtime],
  };
  const options: LanguageClientOptions = {
    documentSelector: [{ scheme: "file", language: "xmip" }],
    outputChannel: output,
  };

  client = new LanguageClient("xmip", "Xmip", server, options);
  await client.start();
}

/**
 * The command: validate the active document on demand and print the report.
 * `xmip/validate` answers a runtime it cannot reach as an error, its contract
 * (ADR-0028), so that one is caught here and printed as REFUSED.
 */
async function validated(output: vscode.LogOutputChannel): Promise<void> {
  const document = vscode.window.activeTextEditor?.document;
  if (document === undefined || client === undefined) {
    void vscode.window.showInformationMessage("Xmip: open a node configuration first.");
    return;
  }

  try {
    const validation = await client.sendRequest(validate, {
      textDocument: { uri: document.uri.toString() },
      text: document.getText(),
    });
    const outcome = validation.valid ? "VALID" : "INVALID";
    output.appendLine(`${outcome} ${document.fileName} (runtime ${validation.runtime})`);
    output.appendLine(validation.report);
  } catch (error) {
    output.appendLine(`REFUSED ${document.fileName}: ${String(error)}`);
  }
  output.show(true);
}

/**
 * The command: the Operations Web, the operator's pages a node serves, in
 * VS Code's own browser view, so a developer sees what a change does. The
 * address is the setting's, the one Start-XmipOperationWeb was given; the
 * shell finds none on its own and draws no page of its own. Without one, it
 * says so and offers to open the setting.
 */
async function openOperations(): Promise<void> {
  const url = vscode.workspace.getConfiguration("xmip").get<string>("operations.url", "");
  if (url === "") {
    const open = "Open Settings";
    const chosen = await vscode.window.showInformationMessage(
      "Xmip: set xmip.operations.url to the address Start-XmipOperationWeb serves.",
      open,
    );
    if (chosen === open) {
      await vscode.commands.executeCommand("workbench.action.openSettings", "xmip.operations.url");
    }
    return;
  }
  await vscode.commands.executeCommand("simpleBrowser.show", url);
}

/** The command: open the active document, cluster.xmip, in the designer. */
async function openDesigner(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined) {
    void vscode.window.showInformationMessage("Xmip: open cluster.xmip first.");
    return;
  }
  await vscode.commands.executeCommand("vscode.openWith", editor.document.uri, viewType);
}
