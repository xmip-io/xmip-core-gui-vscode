// Every Add writes the normal artifact in the current document. No shadow file.
import type { Entry, View } from "./designer.js";
import { button, edit, html, tell } from "./dom.js";
import { keptInput } from "./kept.js";

let pending: { kind: string; name: string; scope: string } | undefined;

export function created(view: View | undefined): Entry | undefined {
  const request = pending;
  pending = undefined;
  if (!request || request.kind !== view?.kind) return undefined;
  return view.entries.find((item) => item.name === request.name && item.scope === request.scope);
}

export function addForm(parent: HTMLElement, view: View): void {
  if (!view.places.length && !view.starts_section) return;
  const name = keptInput(view.kind + ".add");
  name.placeholder = view.title + " name";
  name.setAttribute("aria-label", name.placeholder);
  const where = html("select");
  where.setAttribute("aria-label", "Design in");
  where.setAttribute("data-destination", "");
  for (const place of view.places) {
    where.append(new Option(place.scope + " · " + place.section.join(".")));
  }
  if (view.starts_section) where.append(new Option("New design section…"));
  const owner = keptInput(view.kind + ".owner");
  owner.placeholder = "Section name";
  owner.setAttribute("aria-label", owner.placeholder);
  const destination = () => view.places[where.selectedIndex];
  const changed = (): void => {
    owner.hidden = destination() !== undefined;
  };
  where.onchange = changed;
  changed();
  const start = (): void => {
    const place = destination();
    const artifact = name.value.trim();
    const scope = place?.scope ?? owner.value.trim();
    if (!artifact || (!place && !scope)) {
      tell(!artifact ? "Name the artifact." : "Name the new section.", true);
      (!artifact ? name : owner).focus();
      return;
    }
    pending = { kind: view.kind, name: artifact, scope };
    edit(
      place
        ? { "add-entry": { section: place.section, name: artifact, values: [] } }
        : { "start-section": { owner: scope, kind: view.kind, name: artifact } },
    );
  };
  for (const input of [name, owner]) {
    input.onkeydown = (event) => {
      if (event.key === "Enter") start();
    };
  }
  parent.append(
    html("h3", "Add " + view.title),
    name,
    where,
    owner,
    button("Add", start),
    html("p", "Save at any time. Resolve validation errors before publishing.", "hint"),
  );
}
