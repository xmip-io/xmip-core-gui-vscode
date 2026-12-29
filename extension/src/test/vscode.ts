// VS Code's API as the tests serve it (hooks.ts): only what the extension
// calls, each call recorded for a test to read, and each answer one a test
// sets.

import { posix } from "node:path";

/** A text edit as the extension applied it. */
interface Recorded {
  readonly uri: string;
  readonly range: readonly number[];
  readonly text: string;
}

/** A file as the extension wrote it. */
interface Written {
  readonly path: string;
  readonly text: string;
}

/** What a change listener is told: the document that changed. */
interface Changed {
  readonly contentChanges: readonly unknown[];
  readonly reason?: number;
  readonly document: { readonly uri: { toString(): string } };
}

/** What a configuration listener is told: whether a setting changed. */
interface Configured {
  affectsConfiguration(section: string): boolean;
}

export class Range {
  readonly numbers: readonly number[];

  constructor(...numbers: number[]) {
    this.numbers = numbers;
  }
}

export class WorkspaceEdit {
  readonly replaced: Recorded[] = [];

  replace(uri: { toString(): string }, range: Range, text: string): void {
    this.replaced.push({ uri: uri.toString(), range: range.numbers, text });
  }
}

export class Disposable {
  readonly #disposed: () => void;

  constructor(disposed: () => void) {
    this.#disposed = disposed;
  }

  static from(...owned: readonly { dispose(): unknown }[]): Disposable {
    return new Disposable(() => {
      for (const one of owned) {
        one.dispose();
      }
    });
  }

  dispose(): void {
    this.#disposed();
  }
}

const nothing = new Disposable(() => {});

/** The files there are, by path. */
export const files = new Map<string, string>();

export class FileSystemError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export const clipboard = { text: "" };
export const env = {
  clipboard: {
    readText: () => Promise.resolve(clipboard.text),
    writeText: (text: string) => {
      clipboard.text = text;
      return Promise.resolve();
    },
  },
};

export const applied: Recorded[] = [];
export const written: Written[] = [];
export const executed: unknown[][] = [];
export const messages: string[] = [];
export const settings = new Map<string, string>();
export const commandsRegistered = new Map<string, (...given: unknown[]) => unknown>();
export const editorsRegistered = new Map<string, unknown>();

/** What a test answers, and what the code under test listened with. */
export const scripted: {
  /** What an input box answers: a name typed, or undefined for one cancelled. */
  input: string | undefined;
  /** What a notification answers: the action picked, or undefined for none. */
  action: string | undefined;
  /** The listener to a document's text changing. */
  changed?: (change: Changed) => void;
  /** The listener to the settings changing. */
  configured?: (change: Configured) => void;
  /** What a command run does. */
  executed?: ((command: unknown) => void) | undefined;
} = { input: undefined, action: undefined };

/** Why a text changed, where it was no new step. */
export const TextDocumentChangeReason = { Undo: 1, Redo: 2 };

/** An address that says itself as its path. */
function pathed(path: string): Pathed {
  return { path, toString: () => path, with: (changed) => pathed(changed.path) };
}
interface Pathed {
  readonly path: string;
  toString(): string;
  with(changed: { readonly path: string }): Pathed;
}

export const Uri = {
  /** A file's address, as far as the extension reads one. */
  file: (path: string) => ({
    scheme: "file",
    path,
    toString: () => `file://${path}`,
    with: (changed: { readonly path: string }) => ({ path: changed.path }),
  }),
  joinPath: (base: { readonly path: string }, ...parts: string[]) =>
    pathed(posix.join(base.path, ...parts)),
};

export const ViewColumn = { Beside: 2 };
export const openedDocuments: unknown[] = [];
export const window = {
  showTextDocument: (document: unknown, options: unknown) => {
    openedDocuments.push({ document, options });
    return Promise.resolve();
  },
  activeTextEditor: undefined,
  createOutputChannel: () => ({ dispose(): void {}, appendLine(): void {}, show(): void {} }),
  showInformationMessage: (message: string) => {
    messages.push(message);
    return Promise.resolve(scripted.action);
  },
  showInputBox: () => Promise.resolve(scripted.input),
  showOpenDialog: () =>
    Promise.resolve(picked.path === undefined ? undefined : [Uri.joinPath({ path: picked.path })]),
  registerWebviewViewProvider: (id: string, provider: unknown) => {
    editorsRegistered.set(id, provider);
    return nothing;
  },
  registerCustomEditorProvider: (viewType: string, provider: unknown) => {
    editorsRegistered.set(viewType, provider);
    return nothing;
  },
};

export const commands = {
  registerCommand: (command: string, callback: (...given: unknown[]) => unknown) => {
    commandsRegistered.set(command, callback);
    return nothing;
  },
  executeCommand: (...command: unknown[]) => {
    executed.push(command);
    scripted.executed?.(command[0]);
    return Promise.resolve(undefined);
  },
};

/** A text document over a file, as the extension reads and changes one. */
class Opened {
  readonly uri: { readonly path: string; toString(): string };
  version = 1;
  isDirty = false;
  #text: string;

  constructor(uri: { readonly path: string; toString(): string }, text: string) {
    this.uri = uri;
    this.#text = text;
  }

  getText(): string {
    return this.#text;
  }

  get lineCount(): number {
    return this.#text.split("\n").length;
  }

  lineAt(line: number): { range: { end: { line: number; character: number } } } {
    const { length } = this.#text.split("\n")[line] ?? "";
    return { range: { end: { line, character: length } } };
  }

  replace([line = 0, from = 0, last = 0, to = 0]: readonly number[], text: string): void {
    const starts = [0];
    for (const at of this.#text.matchAll(/\n/g)) starts.push(at.index + 1);
    const [start, end] = [(starts[line] ?? 0) + from, (starts[last] ?? 0) + to];
    this.#text = this.#text.slice(0, start) + text + this.#text.slice(end);
    this.version += 1;
    this.isDirty = true;
  }

  save(): Promise<boolean> {
    files.set(this.uri.path, this.#text);
    this.isDirty = false;
    return Promise.resolve(true);
  }
}

/** The documents open, by their address: a test's own, or one over a file. */
export const documents = new Map<string, { getText(): string }>();

export class RelativePattern {
  readonly folder: string;

  constructor(base: { readonly path: string }, _pattern: string) {
    this.folder = base.path;
  }
}

/** What a dialog to open a file answers. */
export const picked: { path?: string } = {};

export const FileType = { File: 1, Directory: 2 };

/** The folder the workspace is, where a test opens one. */
export const opened: { folder?: string } = {};

export const workspace = {
  getWorkspaceFolder: () =>
    opened.folder === undefined ? undefined : { uri: Uri.joinPath({ path: opened.folder }) },
  openTextDocument: (uri: { readonly path: string; toString(): string }) => {
    const held = documents.get(uri.toString());
    const text = files.get(uri.path);
    if (held !== undefined) return Promise.resolve(held);
    if (text === undefined) return Promise.reject(new FileSystemError("FileNotFound"));
    const made = new Opened(uri, text);
    documents.set(uri.toString(), made);
    return Promise.resolve(made);
  },
  findFiles: ({ folder }: RelativePattern) => {
    const found = [...files.keys()].filter((path) => path.startsWith(`${folder}/`));
    return Promise.resolve(
      found.filter((path) => path.endsWith(".bpmn")).map((path) => Uri.joinPath({ path })),
    );
  },
  isTrusted: true,
  getConfiguration: () => ({
    get: (key: string, fallback: string) => settings.get(key) ?? fallback,
  }),
  onDidChangeConfiguration: (listener: (change: Configured) => void) => {
    scripted.configured = listener;
    return nothing;
  },
  onDidChangeTextDocument: (listener: (change: Changed) => void) => {
    scripted.changed = listener;
    return nothing;
  },
  applyEdit: (edit: WorkspaceEdit) => {
    applied.push(...edit.replaced);
    for (const one of edit.replaced) {
      const document = documents.get(one.uri);
      if (document instanceof Opened) document.replace(one.range, one.text);
    }
    return Promise.resolve(true);
  },
  asRelativePath: (uri: { toString(): string }) => uri.toString(),
  fs: {
    readDirectory: ({ path }: { readonly path: string }) => {
      const beside = [...files.keys()].filter((file) => posix.dirname(file) === path);
      return Promise.resolve(beside.map((file) => [posix.basename(file), FileType.File] as const));
    },
    readFile: (at: { readonly path: string }) => {
      const text = files.get(at.path);
      return text === undefined
        ? Promise.reject(new FileSystemError("FileNotFound"))
        : Promise.resolve(new TextEncoder().encode(text));
    },
    writeFile: (at: { readonly path: string }, bytes: Uint8Array) => {
      files.set(at.path, new TextDecoder().decode(bytes));
      written.push({ path: at.path, text: new TextDecoder().decode(bytes) });
      return Promise.resolve();
    },
  },
};

export class McpStdioServerDefinition {
  readonly command: string;
  readonly args: string[];
  constructor(_label: string, command: string, args: string[]) {
    this.command = command;
    this.args = args;
  }
}
export const lm = {
  definitions: (): McpStdioServerDefinition[] => [],
  registerMcpServerDefinitionProvider: (
    _id: string,
    provider: { provideMcpServerDefinitions(): McpStdioServerDefinition[] },
  ) => {
    lm.definitions = () => provider.provideMcpServerDefinitions();
    return nothing;
  },
};
