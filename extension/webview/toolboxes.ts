// The four palettes organise the tools supplied by the language server.
// Placement and field choices still come from the active document.
import { artifactTool, tool } from "./canvas.js";
import { accepts, portTool, type Target } from "./context.js";
import type { Entry, View } from "./designer.js";
import { byId, html } from "./dom.js";

export const groups = {
  Receive: ["receive-port", "receive-location", "prepare", "debatch", "promote"],
  Process: ["work-process", "transformation", "route", "correlation", "module"],
  Send: ["send-port-group", "send-port", "send-location", "demote"],
  Parties: ["party"],
};

function properties(target: Target, restore: () => void): HTMLElement {
  const fields = html("details", undefined, "properties");
  fields.append(html("summary", "Properties · " + target.entry.name));
  for (const offer of target.entry.offered ?? []) {
    const field = tool(offer.key + (offer.required ? " *" : ""), () => {
      if (!document.getElementById("field-key")) restore();
      if (offer.elements?.length) {
        const row = Array.from(byId("view").querySelectorAll<HTMLElement>("[data-field]"))
          .find((item) => item.dataset["field"] === offer.key);
        row?.querySelector("input")?.focus();
        return;
      }
      const key = byId("field-key") as HTMLInputElement;
      key.value = offer.key;
      key.dispatchEvent(new Event("input"));
      byId("field-value").focus();
    });
    field.title = offer.meaning ?? offer.kind;
    fields.append(field);
  }
  return fields;
}

export function toolboxes(
  parent: HTMLElement,
  views: readonly View[],
  current: View | undefined,
  selected: Entry | undefined,
  add: (view: View, target?: Target) => void,
  restore: () => void,
): void {
  const target = current && selected && current.kind !== "cluster"
    ? { view: current, entry: selected }
    : undefined;
  const byKind = new Map(views.map((view) => [view.kind, view]));
  const closed = new Set(
    Array.from(parent.querySelectorAll<HTMLDetailsElement>(".palette"))
      .filter((box) => !box.open).map((box) => box.dataset["group"]),
  );
  parent.replaceChildren();
  if (target) parent.append(html("li", target.entry.name, "context-name"));
  for (const [label, kinds] of Object.entries(groups)) {
    const row = html("li");
    const box = html("details", undefined, "palette");
    box.dataset["group"] = label;
    box.open = !closed.has(label) || (current !== undefined && kinds.includes(current.kind));
    box.append(html("summary", label));
    for (const kind of kinds) {
      const view = byKind.get(kind);
      if (!view) continue;
      byKind.delete(kind);
      const context = target && accepts(view, target) ? target : undefined;
      const link = context && portTool(context) === kind;
      const item = artifactTool(view.title, (drop) => add(view, drop ?? context), view);
      item.className = "kind";
      if (context) {
        item.classList.add("related");
        item.title = link ? "Link to " + context.entry.name : "Add in " + context.entry.scope;
      }
      if (link) {
        item.classList.add("link");
        item.append(html("small", "Link to " + context.entry.name));
      }
      box.append(item);
      if (target?.view === view && target.entry.offered?.length) {
        box.append(properties(target, restore));
      }
    }
    row.append(box);
    parent.append(row);
  }
  // Infrastructure and new server kinds remain available independently.
  for (const view of byKind.values()) {
    const row = html("li");
    row.append(artifactTool(view.title, () => add(view), view));
    parent.append(row);
  }
}
