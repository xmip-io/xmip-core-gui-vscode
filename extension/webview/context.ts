// Match full paths from the current LSP snapshot, never just display names.
import type { Entry, View } from "./designer.js";
import { button, byId, edit, html, tell } from "./dom.js";
import { keptInput } from "./kept.js";

export interface Target {
  view: View;
  entry: Entry;
}

export function portTool(target: Target): string | undefined {
  const section = target.entry.section;
  if (section.length !== 4 || section[0] !== "xmip_applications") return undefined;
  if (target.view.kind === "receive-port") return "receive-location";
  if (target.view.kind === "send-port") return "send-location";
  return undefined;
}

// Only the server can offer a destination. Dropping on a node or an
// integration selects that holder, dropping on a sibling keeps its owner.
export function placement(tool: View, target: Target): number {
  const section = target.entry.section;
  const owner = target.view.kind === "node" || target.view.kind === "route"
    ? section
    : section.slice(0, -2);
  return tool.places.findIndex((place) =>
    place.section.length === owner.length + 1
    && owner.every((part, index) => place.section[index] === part)
  );
}

export function accepts(tool: View, target: Target): boolean {
  if (tool.kind.endsWith("-location") && target.view.kind.endsWith("-port")) {
    return portTool(target) === tool.kind;
  }
  return placement(tool, target) >= 0;
}

export function locationForm(tool: View, port: Entry, cancel: () => void): void {
  const panel = byId("view");
  const name = keptInput(JSON.stringify(["location", ...port.section]));
  name.placeholder = tool.title + " name";
  name.setAttribute("aria-label", name.placeholder);
  const apply = () => {
    const value = name.value.trim();
    if (!value) {
      tell("Name the Location.", true);
      name.focus();
      return;
    }
    edit({ "port-location": { port: port.section, name: value } });
  };
  name.onkeydown = (event) => {
    if (event.key === "Enter") apply();
    if (event.key === "Escape") cancel();
  };
  panel.replaceChildren(
    html("h2", "Add " + tool.title),
    html("strong", port.name),
    html("p", port.scope, "hint"),
    name,
    button("Add", apply),
    button("Cancel", cancel),
    html(
      "p",
      tool.kind === "send-location"
        ? "Append this name to the delivery order. Bind its address separately."
        : "Link this Location to the selected Receive Port.",
      "hint",
    ),
  );
  name.focus();
}
