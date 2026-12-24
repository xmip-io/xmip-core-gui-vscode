// Exercise the VS Code command with a local output and no running cluster.
import "./hooks.js";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { LanguageClient } from "vscode-languageclient/node";
import { commandsRegistered, executed, window, workspace } from "./vscode.js";
const { integrationCommands } = await import("../integration.js");

void test("environment review stages only a fresh file for the selected revisions", async () => {
  const folder = await mkdtemp(join(tmpdir(), "xmip-review-"));
  const out = { scheme: "file", fsPath: join(folder, "Candidate.xmip") };
  const source = { version: 1, getText: () => "design" };
  const site = { version: 1, getText: () => "values" };
  let change = true;
  let error = "";
  Object.assign(workspace, { openTextDocument: (doc: unknown) => doc });
  Object.assign(window, {
    showOpenDialog: () => [site],
    showSaveDialog: () => {
      if (change) site.version++;
      return out;
    },
    showErrorMessage: (message: string) => {
      error = message;
    },
  });
  const client = {
    sendRequest(method: string, params: unknown) {
      assert.equal(method, "xmip/integration");
      assert.deepEqual(params, {
        text: "design",
        request: { action: "preprocess", values: "values" },
      });
      return { document: "candidate" };
    },
  };
  integrationCommands(() => client as unknown as LanguageClient);
  const review = commandsRegistered.get("xmip.preprocess")!;
  try {
    await review(source);
    assert.match(error, /changed/);
    await assert.rejects(readFile(out.fsPath), { code: "ENOENT" });
    change = false;
    await review(source);
    assert.equal(await readFile(out.fsPath, "utf8"), "candidate");
    assert.deepEqual(executed.at(-1), ["vscode.diff", source, out, "Review environment values"]);
    await review(source);
    assert.match(error, /EEXIST/);
    assert.equal(executed.length, 1);
  } finally {
    await unlink(out.fsPath).catch(() => {});
    await rmdir(folder);
  }
});
