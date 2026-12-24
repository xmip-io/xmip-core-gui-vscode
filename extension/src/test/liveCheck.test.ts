import "./hooks.js";
import assert from "node:assert/strict";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import { settings, workspace } from "./vscode.js";
const { liveCheck } = await import("../liveCheck.js");

void test("only explicit checks in trusted designs launch the configured program", async () => {
  const folder = await mkdtemp(join(tmpdir(), "xmip-check-"));
  const file = join(folder, "example.xmip");
  const profile = join(folder, "verification.toml");
  const cli = join(folder, "program");
  const library = join(folder, "approved library");
  const publication = join(folder, "records");
  const resource = { holder: ["scope"], key: ["module"], name: "Orders", names: "Module" };
  const doc = {
    version: 1,
    uri: { fsPath: file, scheme: "file" },
    getText: () => "saved",
    isDirty: false,
  };
  const document = doc as unknown as vscode.TextDocument;
  let plan: object | undefined;
  const expires = Date.now() + 60000;
  const calls: string[][] = [];
  const server = {
    sendRequest: (method: string, args: Record<string, unknown>) => {
      assert.equal(method, "xmip/verification");
      if (args["operation"] === "plan") {
        assert.equal(args["toml"], "trusted");
        assert.deepEqual(args["resource"], resource);
        return { plan };
      }
      return { passed: args["toml"] === "confirmed", expires };
    },
  } as unknown as LanguageClient;
  let answer = "confirmed";
  const check = liveCheck(() => server, async (program, args) => {
    assert.equal(program, cli);
    calls.push(args);
    return answer;
  });
  try {
    await writeFile(file, "saved");
    await writeFile(profile, "trusted");
    settings.set("verification.cli", cli);
    settings.set("verification.profile", profile);
    assert.equal((await check(document, resource)).passed, false);
    plan = { library, against: "mockup" };
    workspace.isTrusted = false;
    assert.equal((await check(document, resource)).passed, false);
    workspace.isTrusted = true;
    assert.equal(calls.length, 0);
    assert.deepEqual(await check(document, resource), { passed: true, against: "mockup" });
    assert.deepEqual(calls[0], ["probe", library, "--toml"]);
    plan = { publication, node: "Chosen", against: "actual" };
    doc.isDirty = true;
    assert.equal((await check(document, resource)).passed, false);
    assert.equal(calls.length, 1);
    doc.isDirty = false;
    assert.deepEqual(await check(document, resource), { passed: true, against: "actual", expires });
    assert.deepEqual(calls[1], [
      "report",
      "Dependency",
      "--configuration",
      file,
      "--node",
      "Chosen",
      "--publication",
      publication,
      "--toml",
    ]);
    doc.getText = () => "saved\nline\n";
    await writeFile(file, "\uFEFFsaved\nline\r\n");
    assert.equal((await check(document, resource)).passed, true);
    doc.getText = () => "saved";
    await writeFile(file, "saved");
    answer = "unconfirmed";
    assert.equal((await check(document, resource)).passed, false);
    await writeFile(file, "changed");
    assert.equal((await check(document, resource)).passed, false);
    assert.equal(calls.length, 4);
  } finally {
    workspace.isTrusted = true;
    settings.clear();
    await unlink(file);
    await unlink(profile);
    await rmdir(folder);
  }
});

void test("a report expires at its evidence deadline and never clears a newer result", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { Session } = await import("../verification.js");
  const { webview, posted } = await import("./carrier.js");
  const resource = { name: "Orders", names: "Module", holder: ["A"], key: ["module"] };
  for (const against of ["actual", "mockup"] as const) {
    const session = new Session(
      () => true,
      async () => ({ passed: true, against, expires: Date.now() + 500 }),
    );
    session.load(7, { references: [resource] });
    const verify = () =>
      session.verify(
        { version: 7 } as vscode.TextDocument,
        webview as unknown as vscode.Webview,
        7,
        0,
      );
    await verify();
    t.mock.timers.tick(410);
    await verify();
    t.mock.timers.tick(90);
    assert.deepEqual(posted.at(-1), {
      id: 0,
      type: "verification",
      version: 7,
      status: against,
      reason: "",
    });
    t.mock.timers.tick(410);
    assert.match(JSON.stringify(posted.at(-1)), /expired/);
    await verify();
    const length = posted.length;
    session.clear();
    t.mock.timers.tick(500);
    assert.equal(posted.length, length);
  }
});
