// What both designers' webviews draw with: the host to post to, elements
// made in one call, the keyboard's way to what is clicked, and the status
// line. No rule lives here.

/** The part of VS Code's webview API the pages use. */
interface Host {
  postMessage(message: unknown): void;
  /** What the page last kept with `setState`, kept while it is hidden. */
  getState(): unknown;
  setState(state: unknown): void;
}
declare function acquireVsCodeApi(): Host;

/** The extension host, acquired once for the page and kept in this module. */
export const host = acquireVsCodeApi();

const svgNamespace = "http://www.w3.org/2000/svg";

/** The page's element `id`; the page is the extension's own, so it is there. */
export function byId(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`the page has no #${id}`);
  }
  return found;
}

export function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  content?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (content !== undefined) {
    made.textContent = content;
  }
  if (className !== undefined) {
    made.className = className;
  }
  return made;
}

export function svg(
  tag: string,
  attributes: Readonly<Record<string, string | number>>,
): SVGElement {
  const made = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes)) {
    made.setAttribute(name, String(value));
  }
  return made;
}

export function button(label: string, act: () => void): HTMLButtonElement {
  const made = html("button", label);
  made.type = "button";
  made.addEventListener("click", act);
  return made;
}

export function choice(
  options: readonly string[],
  value: string,
  chose: (value: string) => void,
): HTMLSelectElement {
  const made = html("select");
  for (const option of options) {
    made.append(new Option(option, option, false, option === value));
  }
  made.addEventListener("change", () => {
    chose(made.value);
  });
  return made;
}

/**
 * `act` done when Enter or Space is pressed on `element`, the keyboard's way
 * to what a pointer clicks; the key goes no further.
 */
export function keyed(element: SVGElement, act: () => void): void {
  element.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      act();
    }
  });
}

/** The page in the Operations' tokens, light or dark as the editor is, and as it becomes. */
export function themed(): void {
  const { classList, dataset } = document.body;
  const as = (): void => {
    const light = classList.contains("vscode-light")
      || classList.contains("vscode-high-contrast-light");
    dataset["theme"] = light ? "light" : "dark";
  };
  as();
  new MutationObserver(as).observe(document.body, { attributeFilter: ["class"] });
}

/** Say one sentence in the status line; a refusal in the error color. */
export function tell(sentence: string, refused = false): void {
  const said = byId("said");
  said.textContent = sentence;
  said.className = refused ? "refused" : "";
}

let version: number | undefined;

let designing = false;

/** The revision the page shows, and whether an unresolved design may be edited. */
export function revised(revision: number, enabled: boolean): void {
  designing = enabled;
  version = revision;
}

/** An edit to the document, made by the server. */
export function edit(change: object): void {
  host.postMessage({ type: "edit", edit: designing ? { design: change } : change, version });
}

/** An edit to a Work Process's drawing, made by the server. */
export function redraw(change: object): void {
  host.postMessage({ type: "process", edit: change });
}

/** The Work Process `of` opened in place, or a drawing begun or chosen for it. */
export function openProcess(how: "open" | "begin" | "choose", of: object): void {
  host.postMessage({ type: how, of, version });
}

/** What was done on the canvas; the server says what it writes. */
export function gesture(done: object | string): void {
  host.postMessage({ type: "gesture", gesture: done, version });
}

/** What the clipboard holds put on the canvas at `at`. */
export function paste(at: readonly [number, number]): void {
  host.postMessage({ type: "paste", at, version });
}

/** The design as the page shows it given to its cluster's nodes. */
export function publish(): void {
  host.postMessage({ type: "publish", version });
}
