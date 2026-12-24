// Logical Ports and Receive Locations belong to one integration. Send
// Location names belong to a Port. Only an explicit scope can open a binding.
import type { Target } from "./context.js";
import type { Entry, View } from "./designer.js";
import { button, edit, html, tell } from "./dom.js";
import { locationReference } from "./flow.js";
import { keep, keptValue } from "./kept.js";

const kinds = ["receive-port", "receive-location", "send-port", "send-location"];

function samePath(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((word, i) => word === b[i]);
}

interface Selection {
  owner: readonly string[];
  section: readonly string[];
  location?: string;
}

export function portTools(
  path: HTMLElement,
  owner: Entry,
  views: readonly View[],
  properties: (view: View, entry: Entry, parent: HTMLElement) => void,
) {
  const toolbar = html("div", undefined, "port-tools");
  const panel = html("section", undefined, "port-editor");
  panel.hidden = true;
  path.append(toolbar, panel);
  const local: Target[] = [];
  const menu = html("select");
  menu.setAttribute("aria-label", "Edit Port or Location");
  const choices: (() => void)[] = [];
  menu.append(new Option("Edit Port or Location…"));
  function choice(label: string, open: () => void) {
    menu.append(new Option(label));
    choices.push(open);
  }
  menu.onchange = () => {
    choices[menu.selectedIndex - 1]?.();
    menu.selectedIndex = 0;
  };
  function close() {
    keep("port", undefined);
    panel.hidden = true;
    panel.replaceChildren();
    tell("");
  }
  function show(...items: HTMLElement[]) {
    close();
    panel.hidden = false;
    panel.append(button("Close", close), ...items);
    panel.scrollIntoView({ block: "nearest" });
  }
  function remember(section: readonly string[], location?: string) {
    keep("port", { owner: owner.section, section, location });
  }

  function binding(name: string) {
    const view = views.find((v) => v.kind === "send-location");
    if (!view) return;
    const where = html("select");
    where.setAttribute("aria-label", "Binding scope");
    where.append(new Option("Choose a binding scope…"));
    for (const place of view.places) where.append(new Option(place.scope));
    const action = button("Binding", () => {
      const place = view.places[where.selectedIndex - 1];
      if (!place) return;
      const section = [...place.section, name];
      const entry = view.entries.find((e) => samePath(e.section, section));
      if (entry) inspect({ view, entry });
      else {
        remember(section);
        edit({ "add-entry": { section: place.section, name, values: [] } });
      }
    });
    action.disabled = true;
    where.onchange = () => {
      const place = view.places[where.selectedIndex - 1];
      action.disabled = !place;
      if (!place) return;
      action.textContent = view.entries.some((e) => samePath(e.section, [...place.section, name]))
        ? "Edit binding"
        : "Create binding";
    };
    panel.append(html("h4", "Environment binding"), where, action);
  }

  function location(port: Entry, name: string) {
    if (!port.delivery_order?.includes(name)) return;
    const input = html("input");
    input.value = name;
    input.setAttribute("aria-label", "Send Location name");
    show(
      html("h2", "Send Location · " + port.name),
      input,
      button("Update reference", () => {
        const next = input.value.trim();
        const change = locationReference(port, name, next);
        if (!change) return tell("Choose a different unused name.", true);
        remember(port.section, next);
        edit(change);
      }),
      html("p", "Only this Port’s reference changes. Existing bindings stay in place.", "hint"),
    );
    remember(port.section, name);
    binding(name);
  }

  function inspect({ view, entry }: Target) {
    show();
    remember(entry.section);
    properties(view, entry, panel);
    const child = views.find((v) => v.kind === view.kind.replace("-port", "-location"));
    if (child && view.kind.endsWith("-port")) {
      panel.append(button("Add " + child.title, () => create(child, { view, entry })));
    }
  }

  function create(view: View, target?: Target) {
    if (!kinds.includes(view.kind)) return false;
    const place = view.places.find((p) => samePath(p.section.slice(0, -1), owner.section));
    const send = view.kind === "send-location";
    const parents = local.filter((t) => t.view.kind === view.kind.replace("-location", "-port"));
    const port = html("select");
    port.setAttribute("aria-label", "Parent Port");
    port.append(new Option(send ? "Choose a Send Port…" : "Receive Port · link later"));
    for (const parent of parents) {
      port.append(
        new Option(parent.entry.name, parent.entry.name, false, target?.entry === parent.entry),
      );
    }
    const input = html("input");
    input.placeholder = view.title + " name";
    input.setAttribute("aria-label", input.placeholder);
    const add = () => {
      const name = input.value.trim();
      if (!name) return tell("Name the " + view.title + ".", true);
      const parent = parents[port.selectedIndex - 1]?.entry;
      if (send && !parent) return tell("Select a Send Port first.", true);
      if (parent && view.kind.endsWith("-location")) {
        if (send) remember(parent.section, name);
        else if (place) remember([...place.section, name]);
        edit({ "port-location": { port: parent.section, name } });
      } else if (place) {
        remember([...place.section, name]);
        edit({ "add-entry": { section: place.section, name, values: [] } });
      } else tell("No design section is available for this artifact.", true);
    };
    input.onkeydown = (event) => {
      if (event.key === "Enter") add();
      if (event.key === "Escape") close();
    };
    show(html("h2", "New " + view.title), input);
    if (view.kind.endsWith("-location")) panel.append(port);
    panel.append(button("Add", add));
    if (send) {
      panel.append(html(
        "p",
        "The first explicit Location replaces the default "
          + "Port name. Later Locations follow in delivery order.",
        "hint",
      ));
    }
    input.focus();
    return true;
  }

  for (const kind of kinds) {
    const view = views.find((v) => v.kind === kind);
    if (!view) continue;
    toolbar.append(button("+ " + view.title, () => create(view)));
    if (kind === "send-location") continue;
    for (const entry of view.entries) {
      if (!samePath(entry.section.slice(0, -2), owner.section)) continue;
      const target = { view, entry };
      local.push(target);
      choice(view.title + " · " + entry.name, () => inspect(target));
      for (const name of entry.delivery_order ?? []) {
        choice("Send Location · " + entry.name + " / " + name, () => location(entry, name));
      }
    }
  }
  toolbar.append(menu);
  const saved = keptValue<Selection>("port");
  if (saved && samePath(saved.owner, owner.section)) {
    const item = local.find((t) => samePath(t.entry.section, saved.section));
    const view = views.find((v) => v.kind === "send-location");
    const entry = view?.entries.find((e) => samePath(e.section, saved.section));
    if (item && saved.location) location(item.entry, saved.location);
    else if (item) inspect(item);
    else if (view && entry) inspect({ view, entry });
  }
  return { create, inspect, location };
}
