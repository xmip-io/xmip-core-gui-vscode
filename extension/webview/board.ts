// The canvas as it is drawn: the Operations Topology's own shapes under its
// own class names, so one stylesheet draws both. Parts, lines and frames
// stand where the server put them; an unresolved part and one the language
// server has a problem with are marked where Operations shows a mood.

import {
  drawing,
  frame,
  holds,
  issuesOf,
  line,
  nameOf,
  onNodes,
  part,
  selected,
  selects,
  shownAs,
  worded,
} from "./design.js";
import { byId, svg } from "./dom.js";
import { fitted, halfHeight, halfWidth, lettered, type Point, seenIn } from "./geometry.js";
import { keep, keptValue } from "./kept.js";
import type { Drawing, Frame, Line, Part } from "./model.js";

const viewport = byId("viewport");
/** The drawing itself, and what a gesture draws over it. */
const surface = svg("svg", { role: "application", "aria-label": "Cluster canvas" });
const drawn = svg("g", {});
export const overlay = svg("g", { class: "canvas-overlay" });
surface.append(drawn, overlay);
viewport.append(surface);

/** How wide a name may be in its box, clear of the box's round ends. */
const nameWidth = 2 * halfWidth - 10;
/** What measures a name as `.node-label` writes it. */
const ruler = document.createElement("canvas").getContext("2d");
if (ruler !== null) ruler.font = `700 13px ${getComputedStyle(document.body).fontFamily}`;
/** The lines each name is written in, measured once. */
const measured = new Map<string, readonly string[]>();

function linesOf(name: string): readonly string[] {
  let lines = measured.get(name);
  if (lines === undefined) {
    lines = lettered(name, (said) => (ruler?.measureText(said).width ?? 0) <= nameWidth);
    measured.set(name, lines);
  }
  return lines;
}
const smallest = 0.2;
const largest = 3;
/** The scale a name is read at without effort. */
const readable = 0.8;

/** The drawing as the server answered it, no move of the page's own in it. */
let answered = drawing;

/** The one the keyboard is on. */
let current: string | undefined;

/** The scale chosen; none is Fit. */
let zoom = keptValue<number>("zoom");
/** The left and top of the canvas's coordinates at the drawing's corner, and the scale. */
let origin: Point = { x: 0, y: 0 };
let scale = 1;

export const nodes = new Map<string, SVGElement>();
export const links = new Map<string, SVGElement>();
const frames = new Map<Frame, SVGElement>();

/** Select what `ids` are drawn as alone, the keyboard on the last of them. */
export function select(chosen: readonly string[]): void {
  const ids = chosen.map((id) => shownAs(id) ?? id);
  selects(ids);
  current = ids.at(-1) ?? current;
  keep("selected", ids.length > 0 ? ids : undefined);
}

export function currentPart(): Part | undefined {
  return part(current) ?? drawing.parts.find((one) => selected.has(one.id)) ?? drawing.parts[0];
}

/** The keyboard on `id`, and what it is on brought into the window. */
export function focus(id: string): void {
  current = id;
  for (const [one, node] of nodes) node.setAttribute("tabindex", one === id ? "0" : "-1");
  const node = nodes.get(id) ?? links.get(id)?.querySelector<SVGElement>(".link-hit");
  node?.focus({ preventScroll: true });
  node?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

let opened = false;

export function show(next: Drawing): void {
  // What stood at the window's corner stays there, whatever the new reach.
  const kept = corner();
  const turned = opened && onNodes() !== next.frames.some((one) => one.node !== undefined);
  // What a part drawn on a node is in the design is selected there.
  const was = [...selected].map((id) => part(id)?.of ?? id);
  const before = turned ? was : [...selected];
  holds(next);
  answered = next;
  if (turned) {
    zoom = undefined;
    keep("zoom", undefined);
  }
  const known = before.map(shownAs).filter((id) => id !== undefined);
  if (turned || known.length !== selected.size) select(known);
  size(opened && !turned ? kept : undefined);
  opened = true;
  draw();
}

/** The parts selected drawn `by` further on, until the server answers where they stand. */
export function shift(by: Point): void {
  const parts = drawing.parts.map((one) =>
    selected.has(one.id) ? { ...one, x: one.x + by.x, y: one.y + by.y } : one
  );
  holds({ ...drawing, parts });
}

/** What the server last answered drawn again: a gesture was refused. */
export function restore(): void {
  holds(answered);
  draw();
}

/** A place in the drawing's pixels, in the canvas's coordinates. */
function at(pixel: Point): Point {
  return { x: pixel.x / scale + origin.x, y: pixel.y / scale + origin.y };
}

/** Where a pointer is, in the canvas's coordinates. */
export function pointed(event: { readonly clientX: number; readonly clientY: number }): Point {
  const box = surface.getBoundingClientRect();
  return at({ x: event.clientX - box.left, y: event.clientY - box.top });
}

/** The middle of what the window shows. */
export function middle(): Point {
  const { left, top, width, height } = viewport.getBoundingClientRect();
  return pointed({ clientX: left + width / 2, clientY: top + height / 2 });
}

/** The corner of what the window shows, in the canvas's coordinates. */
function corner(): Point {
  return at({ x: viewport.scrollLeft, y: viewport.scrollTop });
}

/**
 * Give the drawing its size: at least the window's, so every place of it
 * takes a drop. With `kept`, the corner the window showed, nothing seen
 * moves on the screen, unless Fit has to scale the whole anew.
 */
export function size(kept?: Point): void {
  const [left, top, width, height] = drawing.reach;
  const box = viewport.getBoundingClientRect();
  const bar = (whole: number, inside: number): number => zoom === undefined ? 0 : whole - inside;
  const window = {
    x: seenIn(box.width, bar(viewport.offsetWidth, viewport.clientWidth)),
    y: seenIn(box.height, bar(viewport.offsetHeight, viewport.clientHeight)),
  };
  const before = scale;
  scale = zoom ?? fitted(width, height, window);
  const [across, down] = [window.x / scale, window.y / scale];
  let [wide, high] = [Math.max(width, across), Math.max(height, down)];
  origin = { x: left - (wide - width) / 2, y: top - (high - height) / 2 };
  const seen = kept !== undefined && kept.x <= left && kept.y <= top
    && kept.x + across >= left + width && kept.y + down >= top + height;
  const stays = kept !== undefined && scale === before && (zoom !== undefined || seen);
  if (stays) {
    origin = { x: Math.min(left, kept.x), y: Math.min(top, kept.y) };
    wide = Math.max(left + width, kept.x + across) - origin.x;
    high = Math.max(top + height, kept.y + down) - origin.y;
  }
  surface.setAttribute("viewBox", `${origin.x} ${origin.y} ${wide} ${high}`);
  // A window's scroll bar would take room the fitted drawing needs.
  surface.style.width = `${Math.floor(wide * scale + 0.01)}px`;
  surface.style.height = `${Math.floor(high * scale + 0.01)}px`;
  if (stays) {
    viewport.scrollLeft = (kept.x - origin.x) * scale;
    viewport.scrollTop = (kept.y - origin.y) * scale;
  }
  // A Work Process opened in place says its own.
  if (document.body.classList.contains("inside")) return;
  byId("scale").textContent = zoom === undefined ? "Fit" : `${Math.round(scale * 100)} %`;
}

/** The window changed: what stood at its corner stays there. */
export function resized(): void {
  size(corner());
}

/** The scale changed by `factor`, what is at `around` staying where it is; none is Fit. */
export function zoomBy(factor: number | undefined, around = middle()): void {
  if (factor === undefined) {
    zoom = undefined;
    size();
  } else {
    const box = viewport.getBoundingClientRect();
    const before = {
      x: (around.x - origin.x) * scale - viewport.scrollLeft,
      y: (around.y - origin.y) * scale - viewport.scrollTop,
    };
    zoom = Math.min(largest, Math.max(smallest, scale * factor));
    size();
    if (box.width > 0) {
      viewport.scrollLeft = (around.x - origin.x) * scale - before.x;
      viewport.scrollTop = (around.y - origin.y) * scale - before.y;
    }
  }
  keep("zoom", zoom);
}

// -- What is drawn ----------------------------------------------------------

function text(className: string, y: number, said: string): SVGElement {
  const made = svg("text", { class: className, "text-anchor": "middle", y });
  made.textContent = said;
  return made;
}

function titled(element: SVGElement, said: string): void {
  const title = svg("title", {});
  title.textContent = said;
  element.prepend(title);
}

/** The Topology's badge: a mark at the corner of a box. */
function badge(sign: string): SVGElement {
  const made = svg("g", { class: "storage-badge", "aria-hidden": "true" });
  const mark = text("", -16, sign);
  mark.setAttribute("x", "32.5");
  made.append(svg("path", { d: "M25 -28 H40 V-7 L32.5 -12 L25 -7 Z" }), mark);
  return made;
}

/** What is said of a part: its name, its kind and everything it lacks. */
export function said(one: Part): string {
  const issues = issuesOf(one).map((issue) => issue.said);
  const kind = one.transport === undefined ? one.title : `${one.title} over ${one.transport}`;
  const large = one.large ? ["Takes large Messages."] : [];
  return [`${one.name}: ${kind}`, ...issues, ...large].join("\n");
}

function drawPart(one: Part): SVGElement {
  const issues = issuesOf(one);
  const wrong = issues.some((issue) => issue.error);
  const state = wrong ? "wrong" : issues.length > 0 ? "unresolved" : "whole";
  const chosen = selected.has(one.id);
  const node = svg("g", {
    class: `topology-node ${one.kind === "party" ? "party " : ""}${state}${
      chosen ? " selected" : ""
    }`,
    transform: `translate(${one.x} ${one.y})`,
    tabindex: one.id === currentPart()?.id ? 0 : -1,
    role: "button",
    "aria-label": said(one).replaceAll("\n", " "),
    "aria-pressed": String(chosen),
  });
  titled(node, said(one));
  const lines = linesOf(one.name);
  // One line stands clear beneath the mark of its state; the first of two beside it.
  const first = lines.length > 1 ? -4 : 0;
  const kind = one.transport === undefined ? one.title : `${one.title} · ${one.transport}`;
  node.append(
    svg("rect", {
      class: "node-body",
      x: -halfWidth,
      y: -halfHeight,
      width: 2 * halfWidth,
      height: 2 * halfHeight,
      rx: 22,
    }),
    svg("circle", { class: "node-state", cx: -41, cy: -14, r: 5 }),
    ...lines.map((said, row) => text("node-label", first + row * 13, said)),
    text("node-kind", lines.length > 1 ? 21 : 14, kind),
  );
  if (state !== "whole") node.append(badge(wrong ? "!" : "?"));
  if ((drawing.joins[one.kind] ?? []).length > 0) {
    for (const side of [-1, 1]) {
      node.append(svg("circle", { class: "edge-handle", cx: side * halfWidth, cy: 0, r: 6 }));
    }
  }
  nodes.set(one.id, node);
  return node;
}

/** What is said of a line: its ends, and a Subscription's filter. */
function saidOfLine(one: Line): string {
  const ends = `${nameOf(one.from) ?? ""} → ${nameOf(one.to) ?? ""}`;
  if (one.relation !== "subscription") return `${ends}: ${one.name}`;
  return `Subscription ${one.name}\n${ends}\n${worded(one, Infinity)}`;
}

const patterns = {
  flow: "configured",
  // External: drawn in its pattern's own color, as an exchange outside is.
  subscription: "publish-consume external-link",
  uses: "operates",
} as const;

function drawLine(one: Line, crowded: ReadonlySet<string>): SVGElement {
  const chosen = selected.has(one.id);
  const touched = selected.has(one.from) || selected.has(one.to);
  const wrong = issuesOf(one).some((issue) => issue.error);
  const classes = [
    "topology-link",
    patterns[one.relation],
    ...(chosen ? ["selected"] : []),
    ...(touched ? ["touched"] : []),
    ...(wrong ? ["wrong"] : []),
  ];
  const link = svg("g", { class: classes.join(" ") });
  titled(link, saidOfLine(one));
  const hit = svg("path", {
    class: "link-hit",
    d: one.path,
    tabindex: -1,
    role: "button",
    "aria-label": saidOfLine(one).replaceAll("\n", " "),
    "aria-pressed": String(chosen),
  });
  link.append(hit, svg("path", { class: "link-line", d: one.path }));
  if (one.relation === "subscription") {
    const figure = text("link-figure", one.y - 6, worded(one));
    figure.setAttribute("x", String(one.x));
    if (crowded.has(one.id) && !chosen) link.classList.add("crowded");
    link.append(figure);
  }
  links.set(one.id, link);
  return link;
}

/** The Subscriptions whose words would be written over a box or another's. */
function crowded(): ReadonlySet<string> {
  const taken = drawing.parts.map((one) => ({ x: one.x, y: one.y, half: halfWidth }));
  const found = new Set<string>();
  for (const one of drawing.lines) {
    if (one.relation !== "subscription") continue;
    const half = worded(one).length * 3;
    const over = taken.some((other) =>
      Math.abs(other.x - one.x) < other.half + half
      && Math.abs(other.y - one.y) < (other.half === halfWidth ? halfHeight + 8 : 12)
    );
    if (over) found.add(one.id);
    else taken.push({ x: one.x, y: one.y, half });
  }
  return found;
}

function drawFrame(one: Frame): SVGElement {
  const chosen = one.id !== undefined && selected.has(one.id);
  const made = svg("g", { class: `topology-focus${chosen ? " selected" : ""}` });
  const { x, y, width, height } = one;
  const label = svg("text", { class: "focus-label", x: x + 20, y: y + 26 });
  label.textContent = `${one.name} `;
  const kind = svg("tspan", { class: "focus-kind" });
  kind.textContent = one.kind;
  label.append(kind);
  const issues = issuesOf(one);
  if (issues.length > 0) {
    const mark = svg("tspan", { class: "focus-kind unresolved" });
    mark.textContent = "  ? unresolved";
    label.append(mark);
    titled(label, issues.map((issue) => issue.said).join("\n"));
  }
  if (one.id !== undefined) {
    label.setAttribute("role", "button");
    label.setAttribute("tabindex", "0");
    label.dataset["frame"] = one.id;
    nodes.set(one.id, label);
  }
  made.append(svg("rect", { class: "focus-frame", x, y, width, height, rx: 28 }), label);
  frames.set(one, made);
  return made;
}

/** The two ends of the one line selected, each taken hold of to lead it elsewhere. */
function drawEnds(): SVGElement[] {
  const only = selected.size === 1 ? line([...selected][0]) : undefined;
  const way = only?.led === true
    ? links.get(only.id)?.querySelector<SVGPathElement>(".link-line")
    : undefined;
  if (way === undefined || way === null) return [];
  const length = way.getTotalLength();
  return (["from", "to"] as const).map((end) => {
    const { x, y } = way.getPointAtLength(end === "from" ? 0 : length);
    const made = svg("circle", { class: "line-end", cx: x, cy: y, r: 7 });
    made.dataset["end"] = end;
    titled(made, "Drag to another part");
    return made;
  });
}

export function draw(): void {
  // Drawn anew for an edit made in the Properties, it leaves the keyboard there.
  const held = document.hasFocus() && drawn.contains(document.activeElement);
  const focused = [...nodes].find(([, node]) => node === document.activeElement)?.[0]
    ?? [...links].find(([, link]) => link.contains(document.activeElement))?.[0];
  nodes.clear();
  links.clear();
  frames.clear();
  const tight = crowded();
  const lines = drawing.lines.toSorted((one, other) =>
    Number(selected.has(one.id)) - Number(selected.has(other.id))
  );
  drawn.replaceChildren(
    ...drawing.frames.map(drawFrame),
    ...lines.map((one) => drawLine(one, tight)),
    ...drawing.parts.map(drawPart),
  );
  drawn.append(...drawEnds());
  markSought();
  surface.classList.toggle("empty", drawing.parts.length === 0);
  if (!held) return;
  // What was renamed has another id, and what was deleted none.
  const now = [focused, current].find((id) => nodes.has(id ?? "") || links.has(id ?? ""));
  if (now === undefined) viewport.focus({ preventScroll: true });
  else focus(now);
}

/** The parts of the kinds `takes` lit, and every other dimmed; none ends it. */
export function light(takes: readonly string[] | undefined, but?: string): void {
  surface.classList.toggle("placing", takes !== undefined);
  for (const one of drawing.parts) {
    const takesIt = takes?.includes(one.kind) === true && one.id !== but;
    nodes.get(one.id)?.classList.toggle("takes", takesIt);
  }
}

/** What is looked for and found, lit while every other is dimmed. */
let sought: ReadonlySet<string> | undefined;

/** `ids` lit as what is looked for, none of them dimmed; none ends it. */
export function seek(ids: readonly string[] | undefined): void {
  sought = ids === undefined ? undefined : new Set(ids);
  markSought();
}

function markSought(): void {
  surface.classList.toggle("seeking", sought !== undefined);
  for (const shown of [nodes, links]) {
    for (const [id, made] of shown) made.classList.toggle("sought", sought?.has(id) === true);
  }
}

/** `id` brought to the middle of the window, near enough to read. */
export function look(id: string): void {
  const framed = frame(id);
  const place = part(id) ?? line(id)
    ?? (framed && { x: framed.x + framed.width / 2, y: framed.y + halfHeight });
  if (place === undefined) return;
  if (scale < readable) {
    zoom = 1;
    size();
    keep("zoom", zoom);
  }
  viewport.scrollLeft = (place.x - origin.x) * scale - viewport.clientWidth / 2;
  viewport.scrollTop = (place.y - origin.y) * scale - viewport.clientHeight / 2;
}

/** The one frame a part would be let go in, marked. */
export function aimFrame(aimed: Frame | undefined): void {
  for (const [one, made] of frames) made.classList.toggle("aimed", one === aimed);
}

/** The one part a gesture would act on, marked. */
export function aim(id: string | undefined): void {
  for (const [one, node] of nodes) node.classList.toggle("aimed", one === id);
}
