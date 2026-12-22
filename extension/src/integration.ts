// The language server owns the package format and all dependency checks.
import { writeFile } from "node:fs/promises";
import * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";

type Running = () => LanguageClient | undefined;
type Action = "export" | "import" | "bindings";

export function integrationCommands(client: Running): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand("xmip.exportIntegration", (uri?: vscode.Uri) =>
      stage(client, "export", uri)),
    vscode.commands.registerCommand("xmip.importIntegration", (uri?: vscode.Uri) =>
      stage(client, "import", uri)),
    vscode.commands.registerCommand("xmip.exportBindings", (uri?: vscode.Uri) =>
      stage(client, "bindings", uri)),
  ];
}

async function choose(title: string, extension: string): Promise<vscode.Uri | undefined> {
  const files = await vscode.window.showOpenDialog({
    title,
    canSelectMany: false,
    filters: { Xmip: [extension] },
  });
  return files?.[0];
}

async function environment(): Promise<vscode.Uri | undefined> {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const uri = input instanceof vscode.TabInputCustom
    ? input.uri
    : vscode.window.activeTextEditor?.document.uri;
  return uri?.path.toLowerCase().endsWith(".xmip")
    ? uri
    : choose("Choose the cluster configuration", "xmip");
}

async function read(uri: vscode.Uri): Promise<string> {
  const document = await vscode.workspace.openTextDocument(uri);
  return document.getText();
}

async function stage(client: Running, action: Action, selected?: vscode.Uri): Promise<void> {
  try {
    const running = client();
    if (!running) throw new Error("Start the Xmip language server first.");
    const source = selected ?? await environment();
    if (!source) return;
    const text = await read(source);
    const ask = async (request: Record<string, string>) => {
      const result = await running.sendRequest<
        { names: string[] } | { document: string } | { refused: string }
      >("xmip/integration", { text, request });
      if ("refused" in result) throw new Error(result.refused);
      return result;
    };
    const request: Record<string, string> = { action };
    if (action === "export") {
      const result = await ask({ action: "list" });
      if (!("names" in result) || !result.names.length) {
        throw new Error("This configuration has no Integrations.");
      }
      const name = await vscode.window.showQuickPick(result.names, {
        title: "Export an Integration with its dependencies",
      });
      if (!name) return;
      request["name"] = name;
    } else {
      const file = await choose("Choose the Integration package", "toml");
      if (!file) return;
      request["package"] = await read(file);
    }
    if (action === "import") {
      const options = [
        "Keep target bindings",
        "Choose a binding profile",
        "Choose a binding profile and site values",
      ];
      const choice = await vscode.window.showQuickPick(options, {
        title: `Stage import into ${source.fsPath}`,
      });
      if (!choice) return;
      if (choice !== options[0]) {
        const profile = await choose("Choose target bindings", "toml");
        if (!profile) return;
        request["bindings"] = await read(profile);
      }
      if (choice === options[2]) {
        const values = await choose("Choose site values", "toml");
        if (!values) return;
        request["values"] = await read(values);
      }
    }
    const result = await ask(request);
    if (!("document" in result)) throw new Error("Expected an Integration document.");
    const out = await vscode.window.showSaveDialog({
      title: action === "import" ? "Save a new candidate configuration" : "Save a new TOML file",
      filters: { Xmip: [action === "import" ? "xmip" : "toml"] },
    });
    if (!out) return;
    if (out.scheme !== "file") throw new Error("Choose a local file.");
    await writeFile(out.fsPath, result.document, { flag: "wx", mode: 0o600 });
    if (action === "import") {
      await vscode.commands.executeCommand("vscode.diff", source, out, "Review Integration import");
    } else {
      await vscode.window.showTextDocument(out);
    }
  } catch (error) {
    void vscode.window.showErrorMessage(`Xmip: ${String(error)}`);
  }
}
