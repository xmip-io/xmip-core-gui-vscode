// The commands that create, rename and delete in cluster.xmip
// (ADR-0064, amendment 2026-10-13). Each asks the developer what the
// server says to ask (which place, which entry, a name, each answer) and
// runs the server's command with the answers; the server makes the edit
// through the runtime's xmip_cluster_edit_v1 and the editor applies it.
// Nothing here knows a section, a key or an edit: the server sends every
// list and every question.

import * as vscode from "vscode";
import type { LanguageClient, RequestType } from "vscode-languageclient/node";
import {
  type AddArguments,
  type Choice,
  type DocumentNamed,
  entries,
  places,
  type Question,
  type RenameArguments,
} from "./requests.js";

/** The running language client, where one runs. */
type Running = () => LanguageClient | undefined;

/** Register the three commands; `client` is the running language client. */
export function registerCommands(client: Running): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand("xmip.add", (given?: AddArguments) => add(client, given)),
    vscode.commands.registerCommand("xmip.delete", () => remove(client)),
    vscode.commands.registerCommand(
      "xmip.rename",
      (given?: RenameArguments) => rename(client, given),
    ),
  ];
}

/** What the server lists over the active document; nothing, said, where none is open. */
async function listed<R>(
  client: Running,
  type: RequestType<DocumentNamed, readonly R[], void>,
): Promise<readonly R[]> {
  const uri = vscode.window.activeTextEditor?.document.uri.toString();
  const running = client();
  if (uri === undefined || running === undefined) {
    void vscode.window.showInformationMessage("Xmip: open cluster.xmip first.");
    return [];
  }
  return running.sendRequest(type, { textDocument: { uri } });
}

/** The developer's answer to `question`: one of its options, or typed. */
async function answered(question: Question): Promise<string | undefined> {
  if (question.options.length === 0) {
    return vscode.window.showInputBox({
      prompt: `${question.key} (${question.kind})`,
      placeHolder: question.kind,
    });
  }
  const picked = await vscode.window.showQuickPick(
    question.options.map((option) => ({ label: option.label, value: option.value })),
    { placeHolder: question.key },
  );
  return picked?.value;
}

async function add(client: Running, given?: AddArguments): Promise<void> {
  let place = given;
  if (place === undefined) {
    const offered = await listed(client, places);
    const picked = await vscode.window.showQuickPick(
      offered.map((one) => ({ label: one.label, place: one })),
      { placeHolder: "Add where" },
    );
    place = picked?.place.arguments;
  }
  if (place === undefined) {
    return;
  }
  const name = await vscode.window.showInputBox({
    prompt: `Name of the new ${place.title}`,
    placeHolder: "name",
  });
  if (name === undefined) {
    return;
  }
  const answers: { key: string; kind: string; value: string }[] = [];
  for (const question of place.questions) {
    const value = await answered(question);
    if (value === undefined) {
      return;
    }
    answers.push({ key: question.key, kind: question.kind, value });
  }
  await vscode.commands.executeCommand("xmip.server.add", { ...place, name, answers });
}

/** Which way to delete: the one there is, or the one the developer picks. */
async function chosen(choices: readonly Choice[]): Promise<Choice | undefined> {
  if (choices.length <= 1) {
    return choices[0];
  }
  const picked = await vscode.window.showQuickPick(
    choices.map((one) => ({ label: one.title, one })),
    { placeHolder: "It is named elsewhere in the file" },
  );
  return picked?.one;
}

async function remove(client: Running): Promise<void> {
  const listing = await listed(client, entries);
  const picked = await vscode.window.showQuickPick(
    listing.map((entry) => ({ label: entry.label, description: entry.description, entry })),
    { placeHolder: "Delete which" },
  );
  if (picked === undefined) {
    return;
  }
  const choice = await chosen(picked.entry.choices);
  if (choice !== undefined) {
    await vscode.commands.executeCommand(choice.command, choice.arguments);
  }
}

async function rename(client: Running, given?: RenameArguments): Promise<void> {
  let entry = given;
  if (entry === undefined) {
    const listing = await listed(client, entries);
    const picked = await vscode.window.showQuickPick(
      listing.map((one) => ({ label: one.label, description: one.description, one })),
      { placeHolder: "Rename which" },
    );
    entry = picked?.one.rename;
  }
  if (entry === undefined) {
    return;
  }
  const name = await vscode.window.showInputBox({
    prompt: `New name for ${entry.title} '${entry.name}'`,
    placeHolder: entry.name,
    value: entry.name,
  });
  if (name !== undefined && name !== entry.name) {
    await vscode.commands.executeCommand("xmip.server.rename", { ...entry, name });
  }
}
