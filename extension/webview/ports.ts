// The ports of a Work Process, left and right of its drawing: what it
// receives and what it publishes, each a container of Subscriptions. A port
// is added with its end chosen or left for later, and what is chosen is
// changed in the Properties (portForm.ts). Which ports there are, what may be
// at their ends and what is open in them are xmip-lsp's.

import { carried, carries, front, reach } from "./docked.js";
import { button, byId, gesture, html, tell } from "./dom.js";
import { keep, keptValue } from "./kept.js";
import type { Tool, Toolbox } from "./model.js";
import {
  find,
  type Picked,
  type Port,
  type Ports,
  type Side,
  sides,
  type Subscription,
  taking,
} from "./port.js";

/** What the host says of the ports. */
export type ToPorts =
  | {
    readonly type: "ports";
    /** None where no cluster design has a Work Process of this drawing. */
    readonly answer?: Ports;
    readonly version: number;
    /** The design they are in, where the page does not show it. */
    readonly design?: string;
  }
  | { readonly type: "gestured"; readonly selected: readonly string[] };

let shown: Ports | undefined;
let version = 0;
let design: string | undefined;
let picked = keptValue<Picked>("port");

let changed: () => void = () => {};
/** What is told when a port is chosen. */
export function onPick(told: () => void): void {
  changed = told;
}

const words = {
  receives: {
    title: "Receives",
    hint: "The Subscriptions that lead to this Work Process: they start it, or resume it",
    add: "Add a port…",
  },
  publishes: {
    title: "Publishes",
    hint: "The Subscriptions that take what this Work Process publishes",
    add: "Add a port…",
  },
} as const;

/** A port added on `side`, its end chosen, or left for later. */
export function add(side: Side, end?: string): void {
  if (shown === undefined) return;
  gesture({ port: { process: shown.process.id, side, ...(end !== undefined && { end }) } });
}

/** What the Properties are told of the ports. */
export function told(): { ports?: Ports; picked?: Picked; version?: number } {
  if (shown === undefined || picked === undefined) return {};
  return { ports: shown, picked, version };
}

export function letGo(): void {
  picked = undefined;
  keep("port", undefined);
}

function pick(next: Picked): void {
  const again = picked?.id === next.id && picked.whole === next.whole;
  picked = next;
  keep("port", picked);
  changed();
  // A second press goes on to its properties.
  if (again) reach();
}

/** The Toolbox's tools for the ports, where there are any. */
export function tools(): readonly Toolbox[] {
  if (shown === undefined) return [];
  const later = "Press it, or drag it onto the drawing; what is at its end is chosen now or later";
  return [{
    title: "Ports",
    offers: sides.map((side): Tool => ({
      label: side === "receives" ? "Port that receives" : "Port that publishes",
      kind: "port",
      hint: `${words[side].hint}. ${later}`,
      tool: { port: side },
      takes: [],
    })),
  }];
}

/** The side of the port `tool` adds; none for a tool of the drawing. */
export function sideOf(tool: Tool): Side | undefined {
  const held = tool.tool;
  if (typeof held !== "object" || held === null || !("port" in held)) return undefined;
  return sides.find((side) => side === held.port);
}

// -- The areas -----------------------------------------------------------------

function drawSubscription(one: Subscription): HTMLElement {
  const item = html("li");
  const made = button("", () => {
    pick({ id: one.id, whole: false });
  });
  made.className = "subscription";
  made.classList.toggle("open", one.open !== undefined);
  made.dataset["id"] = one.id;
  made.setAttribute("aria-pressed", String(picked?.id === one.id && !picked.whole));
  made.title = `Subscription ${one.name}: ${taking(one)}.${
    one.open === undefined ? "" : ` ${one.open}`
  }`;
  made.append(html("span", one.name), html("small", taking(one)));
  item.append(made);
  return item;
}

function drawPort(port: Port): HTMLElement {
  const made = html("article", undefined, "port");
  const [first] = port.subscriptions;
  made.classList.toggle("open", port.open !== undefined);
  const head = button("", () => {
    if (first !== undefined) pick({ id: first.id, whole: true });
  });
  head.className = "end";
  head.setAttribute(
    "aria-pressed",
    String(picked?.whole === true && port.subscriptions.some((one) => one.id === picked?.id)),
  );
  head.title = port.open ?? `${port.title} ${port.name}. Press to change what is at this end`;
  head.append(html("strong", port.name), html("small", port.open ?? port.title));
  const list = html("ul");
  list.append(...port.subscriptions.map(drawSubscription));
  made.append(head, list);
  return made;
}

/** What adds a port: its end chosen at once, or left for later. */
function adder(ports: Ports, side: Side): HTMLElement {
  const made = html("select");
  made.className = "add";
  made.setAttribute("aria-label", `${words[side].title}: add a port`);
  made.title = "Choose what is at its end, which makes the Subscription, or leave it for later";
  made.append(
    new Option(words[side].add, ""),
    ...ports.offers[side].map((end) => new Option(`${end.name} · ${end.title}`, end.id)),
    new Option("Choose later", ""),
  );
  made.addEventListener("change", () => {
    const at = made.selectedIndex;
    made.selectedIndex = 0;
    if (at > 0) add(side, ports.offers[side][at - 1]?.id);
  });
  return made;
}

/** The Subscriptions no part is said to publish to, folded away. */
function unassigned(ports: Ports): readonly HTMLElement[] {
  const count = ports.unassigned.reduce((sum, port) => sum + port.subscriptions.length, 0);
  if (count === 0) return [];
  const made = html("details", undefined, "unassigned");
  const kept = document.querySelector<HTMLDetailsElement>("#publishes .unassigned");
  const inside = picked !== undefined
    && ports.unassigned.some((port) => port.subscriptions.some((one) => one.id === picked?.id));
  made.open = inside || kept?.open === true;
  const summary = html("summary", `Not assigned (${count})`);
  summary.title =
    "Subscriptions the design does not say who publishes to. Choose one to say it is this Work Process";
  made.append(summary, ...ports.unassigned.map(drawPort));
  return [made];
}

function draw(): void {
  for (const side of sides) {
    const area = byId(side);
    const top = area.scrollTop;
    const had = area.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset["id"]
      : undefined;
    area.classList.add("ports");
    if (shown === undefined) {
      area.replaceChildren(
        html("h2", words[side].title),
        html("p", "No cluster design beside this drawing, or above it, runs it yet.", "hint"),
      );
      continue;
    }
    const heading = html("h2", words[side].title);
    const where = design === undefined ? "" : `, in ${design}`;
    heading.title = `${words[side].hint}${where}`;
    area.replaceChildren(
      heading,
      ...shown[side].map(drawPort),
      adder(shown, side),
      ...(side === "publishes" ? unassigned(shown) : []),
    );
    area.scrollTop = top;
    if (had === undefined) continue;
    const again = [...area.querySelectorAll<HTMLElement>("[data-id]")];
    again.find((one) => one.dataset["id"] === had)?.focus({ preventScroll: true });
  }
}

/** The areas drawn, and what was chosen let go where it is no longer there. */
export function drawn(): void {
  if (picked !== undefined && (shown === undefined || find(shown, picked.id) === undefined)) {
    letGo();
  }
  draw();
}

export function received(message: ToPorts): void {
  if (message.type === "gestured") {
    const [id] = message.selected;
    if (id !== undefined) picked = { id, whole: picked?.whole === true && picked.id === id };
    keep("port", picked);
    return;
  }
  shown = message.answer;
  version = message.version;
  design = message.design;
}

export function cleared(): void {
  shown = undefined;
  letGo();
  for (const side of sides) byId(side).replaceChildren();
}

for (const side of sides) {
  const area = byId(side);
  area.addEventListener("dragover", (event) => {
    if (carries(event, "process")) event.preventDefault();
  });
  area.addEventListener("drop", (event) => {
    const tool = carried(event, "process");
    if (tool === undefined) return;
    event.preventDefault();
    front();
    const adds = sideOf(tool);
    if (adds === undefined) tell("Let it go on the drawing.", true);
    else add(adds);
  });
}
