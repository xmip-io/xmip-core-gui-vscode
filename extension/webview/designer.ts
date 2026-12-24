// The designer's webview (ADR-0064, amendments 2026-10-03 and 2026-10-22): the
// cluster file on one canvas, with the toolbox populated by kind and
// entry. Each entry's values are shown as the file writes them and edited in
// place, and what may be set on it is offered; a Route entry is a Xmip
// Application, drawn by routes.ts. It holds no rule: which kinds exist, where
// an entry is, which keys an entry may take, what each means (its tooltip,
// written or offered) and the words or names each may take, and what an
// edit does to the text are all xmip-lsp's, and the TOML is only ever
// written there.

import { artifactViews, canvas, cards, clearCanvas, identities, type Identity, type Issue, problems } from "./canvas.js";
import { toolboxes } from "./toolboxes.js";
import { locationForm, placement, portTool, type Target } from "./context.js";
import { integrations } from "./flow.js";
import { flowCanvas } from "./flowCanvas.js";
import { type Declarations, declare } from "./declarations.js";
import { button, byId, drawing, edit, host, html, tell } from "./dom.js";
import { addForm, created } from "./draft.js";
import type { Part } from "./filter.js";
import { forgetTyped, keep, keptInput, keptText } from "./kept.js";
import { filterStructureAnswered, filterTextAnswered, type Routes, showRoutes } from "./routes.js";

import {
  checked,
  clearVisible,
  indicators,
  invalidate,
  type Reference,
  type Result,
  snapshot,
} from "./verification.js";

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
export interface Entry {
  readonly delivery_order?: readonly string[];
  readonly identities?: readonly Identity[];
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
export interface View {
  readonly starts_section?: boolean;
  readonly declarations?: Declarations;
  readonly kind: string;
  readonly title: string;
  readonly note?: string;
  readonly entries: readonly Entry[];
  readonly places: readonly Place[];
}
interface Views {
  readonly references?: readonly Reference[];
  readonly cluster: string;
  /** The cluster as every surface shows it, and its tooltip: the runtime's. */
  readonly named: { readonly shown: string; readonly title: string };
  readonly views: readonly View[];
}

type ToView =
  | Result
  | { readonly type: "invalidate" }
  | { readonly type: "views"; readonly answer: Views; readonly version: number }
  | { readonly type: "issues"; readonly issues: readonly Issue[] }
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
  mode(false);
  kind = nextKind;
  entry = nextEntry;
  keep("kind", kind);
  keep("entry", entry);
  draw();
}

// -- The navigation: every kind, and its entries ----------------------------

let tracing = keptText("mode") === "flow";
let preferred: Entry | undefined;
const toggle = button("Integration flow", () => {
  preferred = tracing ? undefined : chosenEntry();
  mode(!tracing);
  draw();
});
function mode(enabled: boolean): void {
  tracing = enabled;
  keep("mode", enabled ? "flow" : undefined);
}
byId("bar").append(toggle);
const settings = html("select");
settings.title = "Settings for the open file";
settings.setAttribute("aria-label", "Settings");
settings.addEventListener("change", () => choose("cluster", settings.value || undefined));
byId("bar").append(settings);

function addArtifact(view: View, target?: Target): void {
  if (target && portTool(target) === view.kind) {
    const selectPort = () => choose(target.view.kind, path(target.entry.section));
    selectPort();
    locationForm(view, target.entry, selectPort);
    return;
  }
  choose(view.kind, undefined);
  if (target) {
    const where = shown.querySelector<HTMLSelectElement>("select[data-destination]");
    if (where) {
      where.selectedIndex = placement(view, target);
      where.dispatchEvent(new Event("change"));
    }
  }
}

function drawKinds(artifacts: readonly View[]): void {
  const sections = views?.views.find((view) => view.kind === "cluster")?.entries ?? [];
  settings.hidden = sections.length === 0;
  settings.replaceChildren(new Option("Settings", ""));
  for (const section of sections) {
    settings.append(new Option(section.name, path(section.section)));
  }
  settings.value = kind === "cluster" ? entry ?? "" : "";
  toolboxes(kinds, artifacts, chosenView(), chosenEntry(), addArtifact, draw);
}

// -- A kind: what it is, and where a new entry goes -------------------------

function drawKind(view: View): void {
  if (view.kind === "cluster") return;
  shown.append(html("h2", view.title));
  if (view.note !== undefined) {
    shown.append(html("p", view.note, "hint"));
  }
  if (view.entries.length === 0) {
    shown.append(html("p", "The file holds none.", "hint"));
  }
  declare(shown, view.declarations, `${view.kind}.declare`, edit);
  addForm(shown, view);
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
  indicators(written, value, chosen.section, field.key);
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

  identities(shown, chosen.name, chosen.identities ?? [], chosen.section);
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
  key.id = "field-key";
  key.placeholder = "key, a.b for a sub-table";
  key.setAttribute("list", keys.id);
  const value = keptInput(`${at}.value`);
  value.id = "field-value";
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
  actions.append(key, value, add);
  actions.append(remove);
  shown.append(actions, meaning);

  for (const list of offered.filter((one) => (one.elements ?? []).length > 0)) {
    drawElement(chosen, list);
  }

  if (chosen.routes !== undefined) {
    const drawing = html("section", undefined, "routes");
    const back = button("All artifacts", () => choose(view.kind, undefined));
    byId("board").replaceChildren(back, drawing);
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
  row.dataset["field"] = list.key;
  shown.append(html("h3", `Add to ${list.key}`), row);
}

function draw(): void {
  const artifacts = artifactViews(views?.views ?? []);
  drawKinds(artifacts);
  clearVisible();
  shown.replaceChildren();
  const view = chosenView();
  if (view === undefined) {
    return;
  }
  const chosen = chosenEntry();
  const owners = integrations(artifacts);
  toggle.hidden = owners.length === 0;
  if (!owners.length) mode(false);
  toggle.textContent = tracing ? "Artifacts" : "Integration flow";
  toggle.setAttribute("aria-pressed", String(tracing));
  byId("find").hidden = tracing;
  if (tracing) {
    clearCanvas();
    toolboxes(kinds, artifacts, undefined, undefined, addArtifact, draw);
    flowCanvas(byId("board"), shown, owners, artifacts, views?.references ?? [], preferred, {
      open: (next, artifact) => choose(next.kind, path(artifact.section)),
      drops: cards,
    });
    preferred = undefined;
    return;
  }
  canvas(artifacts, view, chosen, views?.references ?? [], (next, artifact) => {
    choose(next.kind, artifact === undefined ? undefined : path(artifact.section));
  });
  if (chosen === undefined) {
    drawKind(view);
  } else {
    drawEntry(view, chosen);
    kinds.parentElement?.scrollTo(0, 0);
  }
}

window.addEventListener("message", (event: MessageEvent<ToView>) => {
  const message = event.data;
  switch (message.type) {
    case "issues":
      problems(message.issues);
      return;
    case "invalidate":
      invalidate();
      return;
    case "verification":
      checked(message);
      return;
    case "views":
      snapshot(message.version, message.answer.references ?? []);
      drawing(message.version, message.answer.views.some((item) => item.starts_section));
      views = message.answer;
      if (!chosenView()) kind = views.views[0]?.kind ?? "cluster";
      title.textContent = `Xmip cluster ${views.named.shown}`;
      title.title = views.named.title;
      const added = created(chosenView());
      if (added) {
        entry = path(added.section);
        keep("entry", entry);
      }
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
      created(undefined);
      tell(message.reason, true);
      return;
    default:
      return message satisfies never;
  }
});

host.postMessage({ type: "ready" });
