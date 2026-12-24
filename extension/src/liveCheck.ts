// Keep native probes out of the editor process. The CLI and verification
// profile come only from machine settings. Never execute workspace text.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import { promisify } from "node:util";
import * as vscode from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";
import type { Check } from "./verification.js";

interface Plan {
  readonly against: "actual" | "mockup";
  readonly library?: string;
  readonly publication?: string;
  readonly node?: string;
}

const execute = promisify(execFile);

async function run(cli: string, args: string[]): Promise<string> {
  const { stdout } = await execute(cli, args, {
    cwd: dirname(cli),
    encoding: "utf8",
    windowsHide: true,
    shell: false,
  });
  return stdout;
}

function pending(reason: string) {
  return { passed: false, against: "actual" as const, reason };
}

export function liveCheck(client: () => LanguageClient | undefined, invoke = run): Check {
  return async (document, resource) => {
    if (resource.names !== "Module" && resource.names !== "Xmip Application") {
      return pending("No check registered for this resource.");
    }
    const server = client();
    const settings = vscode.workspace.getConfiguration("xmip");
    const cli = settings.get<string>("verification.cli", "");
    const profile = settings.get<string>("verification.profile", "");
    if (!server || !isAbsolute(cli) || !isAbsolute(profile) || !vscode.workspace.isTrusted) {
      return pending(
        "Set the verification CLI and profile on this machine in a trusted workspace.",
      );
    }
    if (document.uri.scheme !== "file") return pending("Open a local design to run this check.");
    const file = document.uri.fsPath;
    const version = document.version;
    const text = document.getText();
    const current = () => {
      const now = vscode.workspace.getConfiguration("xmip");
      return vscode.workspace.isTrusted && client() === server
        && !document.isClosed && version === document.version
        && now.get("verification.cli", "") === cli
        && now.get("verification.profile", "") === profile;
    };
    const toml = await readFile(profile, "utf8");
    const { plan } = await server.sendRequest<{ plan?: Plan }>("xmip/verification", {
      operation: "plan",
      file,
      text,
      toml,
      resource,
    });
    if (!plan || !current() || await readFile(profile, "utf8") !== toml) {
      return pending("No matching verification rule for this design and resource.");
    }
    if (plan.against !== "actual" && plan.against !== "mockup") {
      return pending("The verification rule must identify the actual resource or a mockup.");
    }
    let output: string;
    let operation: string;
    if (plan.library && isAbsolute(plan.library)) {
      operation = "probe";
      output = await invoke(cli, ["probe", plan.library, "--toml"]);
    } else if (
      plan.publication && isAbsolute(plan.publication) && plan.node && !plan.node.startsWith("-")
    ) {
      operation = "report";
      // VS Code presents mixed CRLF and LF as one document line ending.
      const lines = (value: string) => value.replace(/\r\n/g, "\n");
      const saved = async () => {
        if (document.isDirty) return false;
        const disk = (await readFile(file, "utf8")).replace(/^\uFEFF/, "");
        return disk === text || lines(disk) === lines(text);
      };
      if (!await saved() || !current()) {
        return pending("Save this revision before checking deployed resources.");
      }
      output = await invoke(cli, [
        "report",
        "Dependency",
        "--configuration",
        file,
        "--node",
        plan.node,
        "--publication",
        plan.publication,
        "--toml",
      ]);
      if (!await saved()) return pending("The saved design changed. Check again.");
    } else {
      return pending("Use absolute paths to approved resources.");
    }
    if (!current() || await readFile(profile, "utf8") !== toml) {
      return pending("Verification inputs changed. Check again.");
    }
    const result = await server.sendRequest<{ passed?: boolean; expires?: number }>(
      "xmip/verification",
      {
        ...plan,
        operation,
        toml: output,
      },
    );
    if (!current() || result.passed !== true) {
      return pending(
        operation === "report"
          ? "The Dependency Report did not confirm every required deployment with current evidence."
          : "The module did not match the approved identity, version and conformance requirements.",
      );
    }
    if (operation === "report") {
      const expires = result.expires;
      if (!expires || !Number.isSafeInteger(expires) || expires <= Date.now()) {
        return pending("Deployment evidence has expired. Check again.");
      }
      return { passed: true, against: plan.against, expires };
    }
    return { passed: true, against: plan.against };
  };
}
