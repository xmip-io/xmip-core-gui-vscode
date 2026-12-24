// VS Code's API as the tests serve it (hooks.ts): only what the extension
// calls, each call recorded for a test to read, and each answer one a test
// sets.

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
} = { input: undefined, action: undefined };

export const Uri = {
  joinPath: (base: { readonly path: string }, ...parts: string[]) => {
    const path = [base.path, ...parts].join("/").replace(/\/[^/]+\/\.\.\//, "/");
    return { path, toString: () => path };
  },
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
    return Promise.resolve(undefined);
  },
};

export const workspace = {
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
    return Promise.resolve(true);
  },
  asRelativePath: (uri: { toString(): string }) => uri.toString(),
  fs: {
    writeFile: (at: { readonly path: string }, bytes: Uint8Array) => {
      written.push({ path: at.path, text: new TextDecoder().decode(bytes) });
      return Promise.resolve();
    },
  },
};

export const DiagnosticSeverity = { Error: 0, Warning: 1 };
export const diagnostics: {
  severity: number;
  message: string;
  range: { start: { line: number } };
}[] = [];
export const languages = {
  onDidChangeDiagnostics: () => nothing,
  getDiagnostics: () => diagnostics,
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
