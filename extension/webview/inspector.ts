// The one panel of properties: what is selected on the canvas, its values
// changed in place. Which keys there are, what each means and what it may
// be are the server's; a value typed is sent as typed, and the server
// writes it as its kind is written.

import { drawElement, type Offered } from "./declarations.js";
import * as design from "./design.js";
import { canvas } from "./docked.js";
import { button, byId, gesture, html } from "./dom.js";
import { filterForm } from "./filterForm.js";
import {
  type Entry,
  entryAt,
  type Field,
  type Line,
  type Part,
  same,
  type Section,
  type Setting,
  type Views,
} from "./model.js";
import { identities } from "./party.js";
import { indicators } from "./verification.js";

const panel = byId("view");

/** One row: its label, what it is changed in, and its meaning as a tooltip. */
function row(label: string, control: HTMLElement, meaning = "", missing = false): HTMLElement {
  const made = html("label", undefined, missing ? "property missing" : "property");
  made.title = meaning;
  made.append(html("span", missing ? `${label} is missing` : label), control);
  return made;
}

/** What makes the row of a key that may be given and is not, by the key's place. */
const givers = new Map<string, () => void>();

/** A key's place, as its row and its giver are found by. */
function placed(section: Section, key: readonly string[]): string {
  return JSON.stringify([section, key]);
}

/** `made` found by its key. */
function kept(made: HTMLElement, section: Section, key: readonly string[]): HTMLElement {
  made.dataset["key"] = placed(section, key);
  return made;
}

/**
 * The keyboard in the field of `key` in the table at `section`, its row made
 * where nothing is given yet; else in the panel's first field.
 */
export function reach(section: Section, key: readonly string[]): void {
  const found = (at: string): HTMLElement | undefined =>
    [...panel.querySelectorAll<HTMLElement>("[data-key]")].find((row) => row.dataset["key"] === at);
  const places = [key, key.slice(0, 1)].map((one) => placed(section, one));
  for (const at of places) if (found(at) === undefined) givers.get(at)?.();
  const row = places.map(found).find((one) => one !== undefined);
  const field = (row ?? panel).querySelector<HTMLElement>("input, select, textarea");
  field?.focus();
  row?.scrollIntoView({ block: "nearest" });
  row?.classList.add("reached");
}

let lists = 0;

/** An input for a value, its words offered; `give` is called with what was typed. */
function control(
  kind: string,
  value: string,
  words: readonly string[],
  give: (typed: string) => void,
): { readonly parts: readonly HTMLElement[]; readonly input: HTMLInputElement } {
  const input = html("input");
  input.value = value;
  input.spellcheck = false;
  const offered = kind === "boolean" ? ["true", "false"] : words;
  const parts: HTMLElement[] = [input];
  if (offered.length > 0) {
    const list = html("datalist");
    lists += 1;
    list.id = `words-${lists}`;
    list.append(...offered.map((word) => new Option(word, word)));
    input.setAttribute("list", list.id);
    parts.push(list);
  }
  input.addEventListener("change", () => {
    if (input.value !== value) give(input.value);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    input.value = value;
    input.blur();
  });
  return { parts, input };
}

function held(parts: readonly HTMLElement[]): HTMLElement {
  const made = html("span", undefined, "value");
  made.append(...parts);
  return made;
}

/** A field the entry writes. */
function written(views: Views, entry: Entry, field: Field): HTMLElement {
  const { key, kind } = field;
  const names = views.references?.find((one) =>
    same(one.holder, entry.section) && same(one.key, key)
  );
  const { parts, input } = control(
    kind,
    field.plain ?? field.value,
    names?.choices ?? [],
    (value) => {
      gesture({ set: { section: entry.section, key, kind, value } });
    },
  );
  const cell = held(parts);
  indicators(cell, input, entry.section, key);
  return kept(row(key.join("."), cell, field.meaning), entry.section, key);
}

/** What may be given to the entry at `section` and is not. */
interface Free {
  readonly key: readonly string[];
  readonly kind: string;
  readonly required: boolean;
  readonly meaning: string;
  readonly choices: readonly string[];
  readonly value: string;
}

function ofOffer(one: Offered): Free {
  return { ...one, key: [one.key], meaning: one.meaning ?? "", value: "" };
}

function ofSetting(one: Setting): Free {
  const value = one.default === undefined || one.default === null ? "" : String(one.default);
  return { ...one, value };
}

function empty(section: Section, one: Free): HTMLElement {
  const { parts, input } = control(one.kind, "", one.choices, (value) => {
    gesture({ set: { section, key: one.key, kind: one.kind, value } });
  });
  input.placeholder = one.value === "" ? one.kind : `${one.value} unless given`;
  return kept(row(one.key.join("."), held(parts), one.meaning, one.required), section, one.key);
}

function entryRows(views: Views, entry: Entry, settings: readonly Setting[]): HTMLElement {
  const made = html("section", undefined, "properties");

  for (const field of entry.fields) {
    const naming = same(field.key, ["name"]) && field.plain === entry.name;
    if (!naming && field.kind !== "table") made.append(written(views, entry, field));
  }
  const offered = entry.offered ?? [];
  const free = [
    ...offered.filter((one) => (one.elements ?? []).length === 0).map(ofOffer),
    ...settings.filter((one) => same(one.section, entry.section)).map(ofSetting),
  ];
  made.append(...free.filter((one) => one.required).map((one) => empty(entry.section, one)));
  const rest = free.filter((one) => !one.required);
  if (rest.length > 0) {
    const more = html("select");
    more.setAttribute("aria-label", "Give another property");
    more.append(new Option("Give another property…", ""));
    for (const one of rest) {
      const option = new Option(one.key.join("."));
      option.title = one.meaning;
      more.append(option);
    }
    const give = (one: Free): void => {
      const at = rest.indexOf(one);
      if (at < 0) return;
      const added = empty(entry.section, one);
      more.before(added);
      rest.splice(at, 1);
      more.options[at + 1]?.remove();
      more.selectedIndex = 0;
      added.querySelector("input")?.focus();
    };
    more.addEventListener("change", () => {
      const one = rest[more.selectedIndex - 1];
      if (one !== undefined) give(one);
    });
    for (const one of rest) {
      givers.set(placed(entry.section, one.key), () => {
        give(one);
      });
    }
    made.append(more);
  }
  identities(made, entry.name, entry.identities ?? [], entry.section);
  for (const list of offered.filter((one) => (one.elements ?? []).length > 0)) {
    drawElement(made, entry.section, entry.section.join("\u0000"), list);
  }
  return made;
}

function nameRow(id: string, name: string): HTMLElement {
  const { parts } = control("text", name, [], (value) => {
    if (value.trim() !== "") gesture({ rename: { id, name: value } });
  });
  return row("Name", held(parts));
}

function marks(one: { readonly id?: string }): readonly HTMLElement[] {
  return design.issuesOf(one).map((issue) =>
    html("p", issue.said, issue.error ? "undefined wrong" : "undefined")
  );
}

/** Where a table is, as a person reads it. */
function place(section: Section): string {
  return `[${section.join(".")}]`;
}

function drawPart(views: Views, part: Part): void {
  const written = part.sections.length > 0;
  panel.append(
    html("h2", part.name),
    html("p", part.transport === undefined ? part.title : `${part.title} · ${part.transport}`),
    ...marks(part),
  );
  if (written || part.kind === "send-location") panel.append(nameRow(part.id, part.name));
  if (design.onNodes()) panel.append(nodeRow(part));
  if (part.kind === "work-process") {
    const open = button("Open its drawing", () => {
      canvas({ type: "entered", id: part.id });
    });
    open.className = "act";
    open.title = "What it does step by step, here in place (O, or a double-click)";
    panel.append(open);
  }
  if (part.unaddressed) {
    const { parts } = control("address", "", [], (address) => {
      gesture({ address: { id: part.id, address } });
    });
    const address = row("address", held(parts), "Where it receives or delivers", true);
    panel.append(kept(address, part.sections[0] ?? [], ["address"]));
  }
  for (const section of part.sections) {
    const entry = entryAt(views, section);
    if (entry === undefined) continue;
    if (part.sections.length > 1) panel.append(html("h3", place(section)));
    panel.append(entryRows(views, entry, part.settings));
  }
  linesOf(part);
  // What an integration publishes is nothing written, so nothing to copy.
  if (part.kind !== "publication" || design.selected.size > 1) actions();
}

/** The node a part drawn on one runs on, chosen among them. */
function nodeRow(part: Part): HTMLElement {
  const nodes = design.drawing.frames.flatMap((one) => one.node ?? []).filter((one) => one !== "");
  const select = html("select");
  select.append(new Option("On no node yet", ""), ...nodes.map((one) => new Option(one, one)));
  select.value = design.nodeAt(part)?.node ?? "";
  select.addEventListener("change", () => {
    design.run([part], select.value);
  });
  return row("Runs on", select, "The node that runs it; dragging it to the node's frame says so");
}

/** Each line of a part, selected by a press: the lines as the keys reach them. */
function linesOf(part: Part): void {
  const lines = design.drawing.lines.filter((one) => one.from === part.id || one.to === part.id);
  if (lines.length === 0) return;
  const list = html("ul", undefined, "topology-traffic");
  for (const line of lines) {
    const away = line.from === part.id;
    const other = design.part(away ? line.to : line.from)?.name ?? "";
    const words = line.relation === "subscription"
      ? `${away ? "to" : "from"} ${other}: ${design.worded(line)}`
      : away
      ? `${line.name} ${other}`
      : `${other} ${line.name} it`;
    const item = html("li");
    const open = button(words, () => {
      canvas({ type: "chose", ids: [line.id] });
    });
    open.className = "ends";
    item.append(open);
    list.append(item);
  }
  panel.append(html("h3", "Lines"), list);
}

/** An end of a line, chosen among the parts that take it. */
function endRow(line: Line, end: "from" | "to"): HTMLElement {
  const stays = end === "from" ? line.to : line.from;
  const takes = design.takesFrom(stays);
  const own = design.part(line[end]);
  const select = html("select");
  const parts = design.drawing.parts.filter((one) =>
    one.id === line[end]
    || takes.includes(one.kind) && one.id !== stays && one.integration === own?.integration
  );
  select.append(...parts.map((one) => new Option(`${one.name} · ${one.title}`, one.id)));
  select.value = line[end];
  select.disabled = !line.led;
  select.addEventListener("change", () => {
    gesture({ retarget: { line: line.id, end, to: select.value } });
  });
  const made = row(end === "from" ? "From" : "To", select);
  return end === "to" ? kept(made, line.section ?? [], ["destination"]) : made;
}

function drawLine(line: Line): void {
  const subscribes = line.relation === "subscription";
  panel.append(html("h2", line.name), html("p", subscribes ? "Subscription" : "Line"));
  if (subscribes) panel.append(nameRow(line.id, line.name));
  panel.append(...marks(line));
  panel.append(endRow(line, "from"), endRow(line, "to"));
  if (subscribes) {
    const owner = design.part(line.to)?.integration;
    const frame = design.drawing.frames.find((one) => one.section?.at(-1) === owner);
    panel.append(
      filterForm(line, frame),
      html(
        "p",
        "The filter is asked of every Message published in the integration.",
        "hint",
      ),
    );
  }
  if (line.led) actions();
}

function actions(): void {
  const row = html("div", undefined, "actions");
  const one = design.selected.size === 1 ? "" : ` ${design.selected.size}`;
  const parts = design.drawing.parts.some((part) => design.selected.has(part.id));
  if (parts) row.append(button(`Copy${one}`, design.copy));
  const off = parts && design.onNodes();
  row.append(button(off ? `Take off its node${one}` : `Delete${one}`, design.remove));
  for (const act of row.children) act.className = "act";
  panel.append(row);
}

/** The keys of the canvas, said where nothing is selected. */
const keys = [
  ["Drag a tool", "makes the part; its name is typed over"],
  ["Drag from an edge", "or L: draws a line; Enter joins"],
  ["Arrows", "go from part to part; with Ctrl they move it"],
  ["Enter, F2, Delete", "properties, name, take away"],
  ["O, or a double-click", "opens a Work Process's drawing; Escape leaves it"],
  ["Ctrl+F", "finds a part by its name; Enter goes to the next"],
  ["Ctrl+A, C, X, V", "select all, copy, cut, paste"],
  ["A", "arranges every part anew"],
  ["+, −, Home", "zoom, and fit; Space or the wheel button pans"],
] as const;

const keysOnNodes = [
  ["Drag a part", "to the frame of a node: it runs there"],
  ["Arrows", "go from part to part"],
  ["Enter, F2, Delete", "properties, name, take off its node"],
  ["+, −, Home", "zoom, and fit; Space or the wheel button pans"],
] as const;

function drawNothing(): void {
  panel.append(html("h2", "Nothing selected"), html("p", "Select a part or a line.", "hint"));
  const list = html("dl", undefined, "keys");
  for (const [key, does] of design.onNodes() ? keysOnNodes : keys) {
    list.append(html("dt", key), html("dd", does));
  }
  panel.append(list);
}

/** The panel for what is selected, or for the file's own table at `setting`. */
export function inspect(views: Views, setting: Section | undefined): void {
  panel.replaceChildren();
  givers.clear();
  const only = design.selected.size === 1 ? [...design.selected][0] : undefined;
  const [part, line, frame] = [design.part(only), design.line(only), design.frame(only)];
  if (setting !== undefined) {
    const entry = entryAt(views, setting);
    if (entry === undefined) return;
    panel.append(html("h2", entry.name), html("p", place(setting)), entryRows(views, entry, []));
  } else if (part !== undefined) drawPart(views, part);
  else if (line !== undefined) drawLine(line);
  else if (frame?.id !== undefined && frame.section !== undefined) {
    const entry = entryAt(views, frame.section);
    panel.append(
      html("h2", frame.name),
      html("p", frame.kind),
      ...marks(frame),
      nameRow(frame.id, frame.name),
    );
    if (entry !== undefined) panel.append(entryRows(views, entry, []));
    actions();
  } else if (design.selected.size > 0) {
    panel.append(html("h2", `${design.selected.size} selected`));
    const list = html("ul");
    for (const id of design.selected) {
      list.append(html("li", design.nameOf(id)));
    }
    panel.append(list);
    actions();
  } else drawNothing();
}
