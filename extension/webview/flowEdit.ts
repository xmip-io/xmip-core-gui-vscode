// Every drag lives for one rendering of one integration. Only local elements
// supply the edit. The drag payload never carries names or document paths.
import type { Entry } from "./designer.js";
import { edit, html, tell } from "./dom.js";
import { type Flow, reorder, type Step } from "./flow.js";

type Piece =
  | { kind: "source"; node: Step }
  | { kind: "port"; port: Entry }
  | { kind: "branch"; node: Step }
  | { kind: "destination"; node: Step }
  | { kind: "location"; port: Entry; index: number };

function change(flow: Flow, a: Piece, b: Piece) {
  if (a.kind === "port" && b.kind === "source") return flow.link(b.node, a.port);
  if (a.kind === "destination" && b.kind === "branch") return flow.connect(b.node, a.node);
  if (a.kind === "location" && b.kind === "location" && a.port === b.port) {
    return reorder(a.port, a.index, b.index);
  }
  return undefined;
}

export function flowEditor(flow: Flow, inspector: HTMLElement) {
  const pieces = new Map<HTMLElement, Piece>();
  let selected: HTMLElement | undefined;
  let dragging = false;

  function clear() {
    selected = undefined;
    dragging = false;
    for (const item of pieces.keys()) item.classList.remove("flow-picked", "flow-ready");
  }
  function operation(item: HTMLElement) {
    const a = selected && pieces.get(selected);
    const b = pieces.get(item);
    if (!a || !b) return;
    return change(flow, a, b) ?? change(flow, b, a);
  }
  function pick(item: HTMLElement) {
    clear();
    selected = item;
    item.classList.add("flow-picked");
    for (const other of pieces.keys()) {
      if (operation(other)) other.classList.add("flow-ready");
    }
  }
  function apply(item: HTMLElement) {
    const request = operation(item);
    clear();
    if (request) edit(request);
  }

  function bind(item: HTMLElement, piece: Piece) {
    pieces.set(item, piece);
    item.draggable = true;
    item.addEventListener("dragstart", (event) => {
      pick(item);
      dragging = true;
      event.dataTransfer?.setData("application/x-xmip-flow", "link");
    });
    item.addEventListener("dragend", clear);
    item.addEventListener("dragover", (event) => {
      if (!dragging) return;
      event.stopPropagation();
      const allowed = item.classList.contains("flow-ready");
      if (event.dataTransfer) event.dataTransfer.dropEffect = allowed ? "link" : "none";
      if (allowed) event.preventDefault();
    });
    item.addEventListener("drop", (event) => {
      if (!dragging) return;
      event.preventDefault();
      event.stopPropagation();
      apply(item);
    });
    item.addEventListener("keydown", (event) => {
      if (event.key === "Escape") clear();
    });
    item.addEventListener("click", (event) => {
      if (selected) {
        event.stopImmediatePropagation();
        apply(item);
      } else if (["port", "destination", "location"].includes(piece.kind)) {
        pick(item);
        const ready = [...pieces.keys()].find((el) => el.classList.contains("flow-ready"));
        if (ready) {
          ready.focus();
        } else {
          clear();
          tell("No link to change here. Choose another branch or destination.");
        }
      }
    }, true);
  }

  const tools = html("section", undefined, "flow-tools");
  tools.append(
    html("h3", "Edit connections"),
    html(
      "p",
      "Drag or select a Receive Port for the Receive Location, or a destination for a Subscription. "
        + "Choose a highlighted card to apply. Escape cancels.",
      "hint",
    ),
    html("p", "Rerouting changes the destination for every match of that Subscription.", "hint"),
  );
  function offer(name: string, piece: Piece) {
    const item = html("button", name);
    bind(item, piece);
    tools.append(item);
  }
  for (const port of flow.ports) offer("Receive Port · " + port.name, { kind: "port", port });
  for (const node of flow.destinations) {
    offer(node.title + " · " + node.name, { kind: "destination", node });
  }
  inspector.append(tools);
  return bind;
}

export type Bind = ReturnType<typeof flowEditor>;
