// The language client as the tests serve it (hooks.ts): a request's type,
// which names its method, and a client that records what the extension
// asked of it: constructed with its server and documents, started, disposed.

export class RequestType {
  readonly method: string;

  constructor(method: string) {
    this.method = method;
  }
}

interface ServerOptions {
  readonly command: string;
  readonly args: readonly string[];
}

interface ClientOptions {
  readonly documentSelector: readonly unknown[];
}

/** Every client the extension constructed, in order. */
export const clients: LanguageClient[] = [];

export class LanguageClient {
  readonly id: string;
  readonly name: string;
  readonly server: ServerOptions;
  readonly options: ClientOptions;
  started = 0;
  disposed = 0;

  constructor(id: string, name: string, server: ServerOptions, options: ClientOptions) {
    this.id = id;
    this.name = name;
    this.server = server;
    this.options = options;
    clients.push(this);
  }

  start(): Promise<void> {
    this.started += 1;
    return Promise.resolve();
  }

  dispose(): Promise<void> {
    this.disposed += 1;
    return Promise.resolve();
  }
}
