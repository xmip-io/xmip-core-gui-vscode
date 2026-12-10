// What the tests drive: a language client that answers from a script, a
// webview and its panel that record what is posted, and a way to let the
// work an event starts settle.

import { setImmediate } from "node:timers/promises";

/** A request as the client was asked it: its method and its parameters. */
interface Asked {
  readonly method: string;
  readonly params: Readonly<Record<string, unknown>>;
}

/**
 * A language client that answers each method from `answers`: a value is
 * the server's answer, a refusal included; an Error is a request that
 * failed on its way.
 */
export class ScriptedClient {
  readonly asked: Asked[] = [];
  readonly #answers: Readonly<Record<string, unknown>>;

  constructor(answers: Readonly<Record<string, unknown>>) {
    this.#answers = answers;
  }

  sendRequest(
    type: { readonly method: string },
    params: Record<string, unknown>,
  ): Promise<unknown> {
    this.asked.push({ method: type.method, params });
    const answer = this.#answers[type.method];
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  }
}

export const posted: unknown[] = [];

/** The webview's listener, as the carrier gave it. */
const listening: { received?: (message: unknown) => void } = {};

export const webview = {
  options: {},
  html: "",
  cspSource: "vscode-resource:",
  asWebviewUri: (at: { readonly path: string }) => ({ toString: () => `webview:${at.path}` }),
  onDidReceiveMessage: (listener: (message: unknown) => void) => {
    listening.received = listener;
    return { dispose(): void {} };
  },
  postMessage: (message: unknown) => {
    posted.push(message);
    return Promise.resolve(true);
  },
};

export const panel = { webview, onDidDispose: () => ({ dispose(): void {} }) };

/** The message `message` sent by the webview. */
export function send(message: unknown): void {
  listening.received?.(message);
}

/** The work an event started done: every answer the stubs give is already settled. */
export async function settled(): Promise<void> {
  await setImmediate();
}
