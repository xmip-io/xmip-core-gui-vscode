// What a designer's page keeps while VS Code hides it: the webview's state,
// which VS Code holds for the page and gives back when it is shown again
// (Webview API, Persistence: getState and setState are the preferred way).
// What is chosen, a filter being changed and a name typed and not yet added
// are kept here, so a page drawn again is where the developer left it.

import { host, html } from "./dom.js";

/** The page's state, by key, as the page wrote it. */
const kept: Record<string, unknown> = restored();

function restored(): Record<string, unknown> {
  const state = host.getState();
  return typeof state === "object" && state !== null ? { ...state } : {};
}

/** `value` kept under `key`; undefined forgets it. */
export function keep(key: string, value: unknown): void {
  if (value === undefined) {
    delete kept[key];
  } else {
    kept[key] = value;
  }
  host.setState(kept);
}

/** The text kept under `key`, where there is one. */
export function keptText(key: string): string | undefined {
  const value = kept[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * What was kept under `key`, as the type it was kept as: the state is the
 * page's own, written by `keep` alone.
 */
export function keptValue<T>(key: string): T | undefined {
  return kept[key] as T | undefined;
}

/** Where a typed input's text is kept, beneath its own key. */
const typedKey = (key: string): string => `typed.${key}`;

/** An input whose text is kept by `key` as it is typed, until it is forgotten. */
export function keptInput(key: string): HTMLInputElement {
  const made = html("input");
  made.value = keptText(typedKey(key)) ?? "";
  made.addEventListener("input", () => {
    keep(typedKey(key), made.value === "" ? undefined : made.value);
  });
  return made;
}

/** The text typed in the input `key` forgotten: what it was for is done. */
export function forgetInput(key: string): void {
  keep(typedKey(key), undefined);
}

/**
 * Every typed input's text forgotten: the page is drawn again from a
 * document that changed, and draws its inputs empty, as they were made.
 */
export function forgetTyped(): void {
  for (const key of Object.keys(kept).filter((one) => one.startsWith(typedKey("")))) {
    delete kept[key];
  }
  host.setState(kept);
}
