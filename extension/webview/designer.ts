// The designer's webview (ADR-0064, amendments 2026-10-03 and 2026-10-22): the
// cluster's one cluster.xmip, a view per artifact kind, navigated by kind, then
// entry. Each entry's values are shown as the file writes them and edited in
// place, and what may be set on it is offered; a Route entry is a Xmip
// Application, drawn by routes.ts. It holds no rule: which kinds exist, where
// an entry is, which keys an entry may take, what each means (its tooltip,
// written or offered) and the words or names each may take, and what an
// edit does to the text are all xmip-lsp's, and the TOML is only ever
// written there.

import { button, byId, edit, host, html, tell } from "./dom.js";
import type { Part } from "./filter.js";
import { forgetTyped, keep, keptInput, keptText } from "./kept.js";
import { filterStructureAnswered, filterTextAnswered, type Routes, showRoutes } from "./routes.js";

interface Field {
  readonly key: readonly string[];
  readonly value: string;
  readonly kind: string;
  /** What its key means, as the server says, for its tooltip. */
  readonly meaning?: string;
}
/** A key the server offers to set on an entry, and what it may take. */
interface Offered {
  readonly key: string;
  readonly kind: string;
  readonly required: boolean;
  readonly choices: readonly string[];
  readonly meaning?: string;
  /** The keys one element of an array of unnamed tables holds. */
  readonly elements?: readonly Offered[];
}
interface Entry {
  readonly section: readonly string[];
  readonly name: string;
  readonly scope: string;
  readonly fields: readonly Field[];
  readonly offered?: readonly Offered[];
  readonly routes?: Routes;
  readonly problems?: readonly string[];
}
interface Place {
  readonly section: readonly string[];
  readonly scope: string;
}
interface View {
  readonly kind: string;
  readonly title: string;
  readonly note?: string;
  readonly entries: readonly Entry[];
  readonly places: readonly Place[];
}
interface Views {
  readonly cluster: string;
  /** The cluster as every surface shows it, and its tooltip: the runtime's. */
  readonly named: { readonly shown: string; readonly title: string };
  readonly views: readonly View[];
}

type ToView =
  | { readonly type: "views"; readonly answer: Views }
  | { readonly type: "filterText"; readonly answer: { readonly text: string } }
  | { readonly type: "filterStructure"; readonly answer: Part }
  | { readonly type: "refused"; readonly reason: string };

const title = byId("title");
const kinds = byId("kinds");
const shown = byId("view");

let views: Views | undefined;
/** The kind chosen, by its name, kept while the page is hidden. */
let kind = keptText("kind") ?? "cluster";
/** The entry chosen, by its section's path, or none for the kind itself. */
let entry = keptText("entry");
/** Whether the page has drawn the file once since it was loaded. */
let drawnOnce = false;

function path(section: readonly string[]): string {
  return section.join("\u0000");
}

function chosenView(): View | undefined {
  return views?.views.find((view) => view.kind === kind);
}

function chosenEntry(): Entry | undefined {
  return chosenView()?.entries.find((candidate) => path(candidate.section) === entry);
}

function choose(nextKind: string, nextEntry: string | undefined): void {
  kind = nextKind;
  entry = nextEntry;
  keep("kind", kind);
  keep("entry", entry);
  draw();
}

// -- The navigation: every kind, and its entries ----------------------------

function drawKinds(): void {
  kinds.replaceChildren();
  for (const view of views?.views ?? []) {
    const item = html("li", undefined, view.kind === kind ? "chosen" : undefined);
    const label = `${view.title} (${view.entries.length})`;
    const open = button(label, () => {
      choose(view.kind, undefined);
    });
    open.className = "kind";
    item.append(open);
    if (view.kind === kind && view.entries.length > 0) {
      const list = html("ul");
      for (const listed of view.entries) {
        const here = path(listed.section) === entry;
        const line = html("li", undefined, here ? "chosen" : undefined);
        const name = listed.scope === "" ? listed.name : `${listed.name} · ${listed.scope}`;
        line.append(button(name, () => {
          choose(view.kind, path(listed.section));
        }));
        list.append(line);
      }
      item.append(list);
    }
    kinds.append(item);
  }
}

// -- A kind: what it is, and where a new entry goes -------------------------

function drawKind(view: View): void {
  shown.append(html("h2", view.title));
  if (view.note !== undefined) {
    shown.append(html("p", view.note, "hint"));
  }
  if (view.entries.length === 0) {
    shown.append(html("p", "The file holds none.", "hint"));
  }
  if (view.kind === "node") {
    const name = keptInput("node.declare");
    name.placeholder = "node name";
    shown.append(
      html("h3", "Declare a node"),
      name,
      button("Add", () => {
        edit({ "add-node": { name: name.value } });
      }),
    );
  }
  if (view.places.length > 0) {
    const where = html("select");
    for (const place of view.places) {
      where.append(new Option(`${place.section.join(".")} · ${place.scope}`, path(place.section)));
    }
    const name = keptInput(`${view.kind}.add`);
    name.placeholder = "name";
    const add = button("Add", () => {
      const place = view.places.find((candidate) => path(candidate.section) === where.value);
      if (place !== undefined) {
        edit({ "add-entry": { section: place.section, name: name.value, values: [] } });
      }
    });
    shown.append(html("h3", `Add a ${view.title}`), where, name, add);
  }
}

// -- An entry: its values as the file writes them ---------------------------

/** One of the entry's values, in a row of the table: its key, value, kind and acts. */
function drawField(chosen: Entry, field: Field): HTMLTableRowElement {
  const value = html("input");
  value.value = field.value;
  value.spellcheck = false;
  const set = (): void => {
    edit({ set: { section: chosen.section, key: field.key, value: value.value } });
  };
  value.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      set();
    }
  });
  const name = html("td", field.key.join("."));
  name.title = field.meaning ?? "";
  const written = html("td");
  written.append(value);
  const acts = html("td");
  acts.append(
    button("Set", set),
    button("Remove", () => {
      edit({ remove: { section: chosen.section, key: field.key } });
    }),
  );
  const line = html("tr");
  line.append(name, written, html("td", field.kind, "hint"), acts);
  return line;
}

function drawEntry(view: View, chosen: Entry): void {
  shown.append(html("h2", `${view.title} ${chosen.name}`));
  shown.append(html("p", `[${chosen.section.join(".")}] · ${chosen.scope}`, "hint"));
  for (const problem of chosen.problems ?? []) {
    shown.append(html("p", problem, "undefined"));
  }

  const table = html("table", undefined, "fields");
  for (const field of chosen.fields) {
    table.append(drawField(chosen, field));
  }
  shown.append(table);

  // What may be set, as the server offers it: a key's kind, whether it is
  // required, what it means (beneath the key and as its tooltip) and the
  // words or names its value may take.
  const offered = chosen.offered ?? [];
  const keys = html("datalist");
  keys.id = "offered-keys";
  for (const one of offered) {
    const option = new Option(`${one.kind}${one.required ? " · required" : ""}`, one.key);
    option.title = one.meaning ?? "";
    keys.append(option);
  }
  const meaning = html("p", undefined, "hint");
  const values = html("datalist");
  values.id = "offered-values";
  const at = path(chosen.section);
  const key = keptInput(`${at}.key`);
  key.placeholder = "key, a.b for a sub-table";
  key.setAttribute("list", keys.id);
  const value = keptInput(`${at}.value`);
  value.placeholder = "value in TOML: \"text\", 4, true";
  value.setAttribute("list", values.id);
  key.addEventListener("input", () => {
    values.replaceChildren();
    const one = offered.find((candidate) => candidate.key === key.value);
    for (const word of one?.choices ?? []) {
      values.append(new Option(word, `"${word}"`));
    }
    meaning.textContent = one?.meaning ?? "";
    key.title = one?.meaning ?? "";
  });
  shown.append(keys, values);
  const add = button("Set", () => {
    edit({ set: { section: chosen.section, key: key.value.split("."), value: value.value } });
  });
  const remove = button(`Remove ${chosen.name}`, () => {
    edit({ "remove-entry": { section: chosen.section } });
  });
  const actions = html("div", undefined, "actions");
  actions.append(key, value, add, remove);
  shown.append(actions, meaning);

  for (const list of offered.filter((one) => (one.elements ?? []).length > 0)) {
    drawElement(chosen, list);
  }

  if (chosen.routes !== undefined) {
    const drawing = html("section", undefined, "routes");
    shown.append(html("h3", "Routes"), drawing);
    showRoutes(drawing, chosen.routes);
  }
}

/**
 * A form adding one element to an array of unnamed tables, such as a
 * Party's identity: one value for each key the server offers, in TOML.
 */
function drawElement(chosen: Entry, list: Offered): void {
  const row = html("div", undefined, "actions");
  const inputs: { readonly inner: Offered; readonly value: HTMLInputElement }[] = [];
  for (const inner of list.elements ?? []) {
    const value = keptInput(`${path(chosen.section)}.${list.key}.${inner.key}`);
    value.placeholder = `${inner.key}${inner.required ? " (required)" : ""}, in TOML`;
    value.title = inner.meaning ?? "";
    if (inner.choices.length > 0) {
      const words = html("datalist");
      words.id = `offered-${list.key}-${inner.key}`;
      for (const word of inner.choices) {
        words.append(new Option(word, `"${word}"`));
      }
      value.setAttribute("list", words.id);
      row.append(words);
    }
    inputs.push({ inner, value });
    row.append(value);
  }
  const add = button(`Add to ${list.key}`, () => {
    const values = inputs
      .filter((input) => input.value.value !== "")
      .map((input) => ({ key: [input.inner.key], value: input.value.value }));
    edit({ "add-element": { section: chosen.section, key: [list.key], values } });
  });
  row.append(add);
  shown.append(html("h3", `Add to ${list.key}`), row);
}

function draw(): void {
  drawKinds();
  shown.replaceChildren();
  const view = chosenView();
  if (view === undefined) {
    return;
  }
  const chosen = chosenEntry();
  if (chosen === undefined) {
    drawKind(view);
  } else {
    drawEntry(view, chosen);
  }
}

window.addEventListener("message", (event: MessageEvent<ToView>) => {
  const message = event.data;
  switch (message.type) {
    case "views":
      views = message.answer;
      title.textContent = `Xmip cluster ${views.named.shown}`;
      title.title = views.named.title;
      if (chosenEntry() === undefined) {
        entry = undefined;
        keep("entry", entry);
      }
      // Drawn again from a document that changed, the inputs start empty;
      // drawn first after the page was hidden, they hold what was typed.
      if (drawnOnce) {
        forgetTyped();
      }
      drawnOnce = true;
      tell("");
      draw();
      return;
    case "filterText":
      filterTextAnswered(message.answer.text);
      return;
    case "filterStructure":
      filterStructureAnswered(message.answer);
      return;
    case "refused":
      tell(message.reason, true);
      return;
    default:
      return message satisfies never;
  }
});

host.postMessage({ type: "ready" });
