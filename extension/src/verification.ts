// Resource checks are explicit and use the exact reference supplied by the LSP.
// Never accept a result, a file name or a resource name from a webview.
import type * as vscode from "vscode";

export interface Resource {
  readonly holder: readonly string[];
  readonly key: readonly string[];
  readonly index?: number;
  readonly names: string;
  readonly name: string;
}

export type Check = (
  document: vscode.TextDocument,
  resource: Resource,
) => Promise<{ passed: boolean; against: "actual" | "mockup"; reason?: string; expires?: number }>;

export interface VerificationApi {
  registerResourceCheck(kind: string, check: Check): vscode.Disposable;
}

const checks = new Map<string, Check>();

export const verification: VerificationApi = {
  registerResourceCheck(kind, check) {
    if (!kind.trim() || checks.has(kind)) throw new Error("Missing or duplicate resource kind");
    checks.set(kind, check);
    return {
      dispose() {
        if (checks.get(kind) === check) checks.delete(kind);
      },
    };
  },
};

// The runtime exposes Party identities separately from editable TOML fields.
interface Entry {
  section: string[];
  identities?: { secret?: string }[];
}

function withSecrets(answer: object, items: Resource[]): Resource[] {
  const extra: Resource[] = [];
  if ("views" in answer && Array.isArray(answer.views)) {
    for (const view of answer.views as { entries?: Entry[] }[]) {
      for (const entry of view.entries ?? []) {
        entry.identities?.forEach(({ secret }, index) => {
          if (secret) {
            extra.push({
              holder: entry.section,
              key: ["identities", String(index), "secret"],
              names: "Secret",
              name: secret,
            });
          }
        });
      }
    }
  }
  return extra.length ? [...items, ...extra] : items;
}

export class Session {
  readonly #trusted: () => boolean;
  readonly #builtin: Check | undefined;
  constructor(trusted: () => boolean, builtin?: Check) {
    this.#trusted = trusted;
    this.#builtin = builtin;
  }

  #version = -1;
  #items: Resource[] = [];
  #running = new Map<number, symbol>();
  #expiry = new Map<number, ReturnType<typeof setTimeout>>();

  clear(): void {
    this.#version = -1;
    this.#items = [];
    this.#running.clear();
    for (const timer of this.#expiry.values()) clearTimeout(timer);
    this.#expiry.clear();
  }

  load(version: number, answer: object): object {
    this.clear();
    this.#version = version;
    const items = "references" in answer && Array.isArray(answer.references)
      ? answer.references
      : [];
    this.#items = withSecrets(answer, items);
    return this.#items === items ? answer : { ...answer, references: this.#items };
  }

  // One deadline from the oldest required observation and the site's allowed age.
  #expire(webview: vscode.Webview, version: number, id: number, expires: number): void {
    const delay = Math.min(expires - Date.now(), 2 ** 31 - 1);
    const timer = setTimeout(() => {
      if (this.#expiry.get(id) !== timer) return;
      if (Date.now() < expires) return this.#expire(webview, version, id, expires);
      this.#expiry.delete(id);
      void webview.postMessage({
        type: "verification",
        version,
        id,
        status: "pending",
        reason: "Deployment evidence expired. Check again.",
      });
    }, delay);
    this.#expiry.set(id, timer);
  }

  async verify(
    document: vscode.TextDocument,
    webview: vscode.Webview,
    version: number,
    id: number,
  ): Promise<void> {
    if (!Number.isSafeInteger(id) || version !== this.#version || version !== document.version) {
      return;
    }
    const item = this.#items[id];
    if (!item?.name) return;
    const previous = this.#expiry.get(id);
    if (previous) clearTimeout(previous);
    this.#expiry.delete(id);
    const ticket = Symbol();
    this.#running.set(id, ticket);
    const current = () => checks.get(item.names) ?? this.#builtin;
    const check = current();
    let status = "pending";
    let reason = "No check registered for this resource.";
    if (!this.#trusted()) {
      reason = "Resource checks require a trusted workspace.";
    } else if (check) {
      // Only pass the named reference. Choices and unrelated targets stay in the designer.
      const { holder, key, index, name, names } = item;
      try {
        const result = await check(document, {
          holder: [...holder],
          key: [...key],
          name,
          names,
          ...(index === undefined ? {} : { index }),
        });
        if (
          result?.passed === true && (result.against === "actual" || result.against === "mockup")
          && current() === check && this.#trusted()
        ) {
          if (result.expires !== undefined) {
            this.#expire(webview, version, id, result.expires);
          }
          status = result.against;
          reason = "";
        } else {
          reason = result?.reason ?? "The check did not confirm this resource.";
        }
      } catch {
        reason = "The resource check could not complete.";
      }
    }
    if (this.#running.get(id) !== ticket || version !== document.version) return;
    this.#running.delete(id);
    await webview.postMessage({ type: "verification", version, id, status, reason });
  }
}
