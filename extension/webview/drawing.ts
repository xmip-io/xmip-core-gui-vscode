// A Work Process drawn (ADR-0066, amendment 2026-10-22), in its own page or
// in place on the cluster's canvas: a BPMN 2.0 design in SVG from what
// xmip-lsp answers (events as
// circles, tasks as rounded rectangles with a glyph, gateways as diamonds,
// a subprocess as a dashed frame, flows through their waypoints) with a
// dragging and connecting. Its tools and its properties are the Toolbox's and
// the Properties', which it tells what they show (docked.ts). It holds no rule: which kinds exist, where a shape stands, what an edit does
// to the design and what keeps it from compiling are the server's, and the
// XML is only ever written there.

import {
  depth,
  type Diagram,
  diamond,
  type Flow,
  inside,
  round,
  type Shape,
  straight,
  upright,
  wrapped,
} from "./diagram.js";
import { carried, carries, front, properties, reach, toolbox } from "./docked.js";
import { byId, host, keyed, redraw, svg, tell } from "./dom.js";
import { fitted, type Point, seenIn } from "./geometry.js";
import { keep, keptValue } from "./kept.js";
import type { Tool } from "./model.js";
import * as ports from "./ports.js";

/** What the host says of a drawing. */
export type ToDrawing =
  | { readonly type: "diagram"; readonly answer: Diagram }
  | { readonly type: "compiled"; readonly folder: string }
  | ports.ToPorts;

/** Connecting: the step a flow starts from, once one is chosen. */
interface Connecting {
  readonly from?: string;
}
/** What the page keeps while it is hidden (kept.ts). */
interface Kept {
  readonly chosen: string | undefined;
  readonly adding: string | undefined;
  readonly connecting: Connecting | undefined;
}

const holder = byId("canvas-holder");

const restored = keptValue<Kept>("process");
let drawn: Diagram | undefined;
/** What is chosen: a step or a flow, by its identifier. */
let chosen = restored?.chosen;
/** The kind the palette armed, added where the canvas is clicked next. */
let adding = restored?.adding;
/** Connecting, once Connect is pressed. */
let connecting = restored?.connecting;

/** The scale chosen; none is Fit. */
let zoom = keptValue<number>("processZoom");
let scale = 1;
const [smallest, largest] = [0.1, 4];

/** What is chosen, armed or being connected, kept while the page is hidden. */
function remember(): void {
  const kept: Kept = { chosen, adding, connecting };
  keep("process", kept);
}

// -- The scale -----------------------------------------------------------------

/** The drawing as large as its scale says, and never smaller than what is seen. */
function sized(): void {
  const canvas = holder.querySelector("svg");
  if (canvas === null || drawn === undefined) return;
  const box = holder.getBoundingClientRect();
  // A scroll bar is there only where a scale was chosen: Fit needs none.
  const bar = (whole: number, inner: number): number => zoom === undefined ? 0 : whole - inner - 2;
  const window = {
    x: seenIn(box.width - 2, bar(holder.offsetWidth, holder.clientWidth)),
    y: seenIn(box.height - 2, bar(holder.offsetHeight, holder.clientHeight)),
  };
  scale = zoom ?? fitted(drawn.width, drawn.height, window);
  const wide = Math.max(drawn.width, window.x / scale);
  const high = Math.max(drawn.height, window.y / scale);
  canvas.setAttribute("viewBox", `0 0 ${wide} ${high}`);
  canvas.style.width = `${Math.floor(wide * scale + 0.01)}px`;
  canvas.style.height = `${Math.floor(high * scale + 0.01)}px`;
  byId("scale").textContent = zoom === undefined ? "Fit" : `${Math.round(scale * 100)} %`;
}

/** Where the pointer is in the drawing. */
function pointed(event: MouseEvent): Point {
  const at = holder.querySelector("svg")?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return { x: (event.clientX - at.left) / scale, y: (event.clientY - at.top) / scale };
}

/** The scale changed by `factor`, what is at `around` staying where it is; none is Fit. */
export function zoomBy(factor: number | undefined, around?: Point): void {
  const from = around ?? {
    x: (holder.scrollLeft + holder.clientWidth / 2) / scale,
    y: (holder.scrollTop + holder.clientHeight / 2) / scale,
  };
  const before = { x: from.x * scale - holder.scrollLeft, y: from.y * scale - holder.scrollTop };
  zoom = factor === undefined ? undefined : Math.min(largest, Math.max(smallest, scale * factor));
  keep("processZoom", zoom);
  sized();
  holder.scrollLeft = from.x * scale - before.x;
  holder.scrollTop = from.y * scale - before.y;
}

holder.addEventListener("wheel", (event) => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  zoomBy(event.deltaY < 0 ? 1.1 : 1 / 1.1, pointed(event));
}, { passive: false });
holder.addEventListener("keydown", (event) => {
  const whole = event.key === "Home" || ((event.ctrlKey || event.metaKey) && event.key === "0");
  if (!whole && event.key !== "+" && event.key !== "-") return;
  event.preventDefault();
  zoomBy(whole ? undefined : event.key === "+" ? 1.1 : 1 / 1.1);
});
new ResizeObserver(sized).observe(holder);
// Brought to the front, the drawing has the keyboard.
window.addEventListener("focus", () => {
  if (document.activeElement !== document.body) return;
  holder.querySelector<SVGElement>("svg")?.focus({ preventScroll: true });
});

// -- The tools ---------------------------------------------------------------

/** What draws a flow from one step to another. */
const connects: Tool = {
  label: "Connect",
  kind: "flow",
  hint: "Connect two steps: press it, the step a flow starts from and the one it leads to",
  tool: "connect",
  takes: [],
};

/** The Toolbox told what the design format offers, and which of it is armed. */
function drawTools(diagram: Diagram): void {
  const tools = (attached: boolean, hint: string): readonly Tool[] =>
    diagram.kinds.filter(([kind]) => diagram.boundaries.includes(kind) === attached)
      .map(([kind, label]) => ({ label, kind, hint: `${label}. ${hint}`, tool: kind, takes: [] }));
  const steps = tools(false, "Drag it onto the canvas, or press it and then the canvas");
  const attached = tools(true, "Drag it onto a task or subprocess, or press it and then the step");
  const flows = [connects];
  const armed = connecting === undefined
    ? diagram.kinds.find(([kind]) => kind === adding)?.[1]
    : connects.label;
  toolbox({
    type: "toolbox",
    of: "process",
    boxes: [
      { title: "Steps", offers: steps },
      { title: "On a step", offers: attached },
      { title: "Flow", offers: flows },
      ...ports.tools(),
    ].filter((box) => box.offers.length > 0),
    armed,
  });
}

/** `tool` pressed in the Toolbox: armed for the next click on the canvas, or let go of. */
export function pressed(tool: Tool, how: "click" | "double" | "key"): void {
  if (drawn === undefined || how === "double") return;
  const side = ports.sideOf(tool);
  if (side !== undefined) return ports.add(side);
  if (tool.tool === connects.tool) {
    connecting = connecting === undefined ? {} : undefined;
    adding = undefined;
    tell(connecting === undefined ? "" : "Click the step a flow starts from.");
  } else {
    const kind = String(tool.tool);
    adding = adding === kind ? undefined : kind;
    connecting = undefined;
    tell(adding === undefined ? "" : arming(drawn, kind));
  }
  remember();
  drawTools(drawn);
  if (how === "key") front();
}

function arming(diagram: Diagram, kind: string): string {
  return diagram.boundaries.includes(kind)
    ? "Click the task or subprocess it is attached to."
    : "Click the canvas where it goes.";
}

holder.addEventListener("dragover", (event) => {
  if (carries(event, "process")) event.preventDefault();
});
holder.addEventListener("drop", (event) => {
  const tool = carried(event, "process");
  if (tool === undefined || drawn === undefined) return;
  event.preventDefault();
  front();
  const added = tool.tool === connects.tool || ports.sideOf(tool) !== undefined;
  if (added) return pressed(tool, "click");
  const kind = String(tool.tool);
  const id = (event.target as Element).closest<SVGElement>(".shape")?.dataset["id"];
  const on = drawn.nodes.find((shape) => shape.id === id);
  if (drawn.boundaries.includes(kind)) {
    if (on === undefined) tell("Let it go on the task or subprocess it is attached to.", true);
    else attach(kind, on);
    return;
  }
  // What is let go in a subprocess, or on a step of it, stands in it.
  const within = on?.presentation.figure === "frame" ? on.id : on?.parent;
  place(kind, pointed(event), within ?? undefined);
});

/** A step of `kind` added with the pointer well inside it, whatever its figure. */
function place(kind: string, at: Point, within?: string): void {
  const [x, y] = [Math.max(0, Math.round(at.x - 18)), Math.max(0, Math.round(at.y - 18))];
  redraw({ edit: "add", kind, x, y, ...(within !== undefined && { within }) });
}

/** A boundary of `kind` added on `shape`. */
function attach(kind: string, shape: Shape): void {
  const [x, y] = [shape.x + shape.width - 18, shape.y + shape.height - 18];
  redraw({ edit: "add", kind, x, y, attached: shape.id });
}

// -- The canvas ----------------------------------------------------------------

function drawCanvas(diagram: Diagram): void {
  // Drawn again while the keyboard is in the drawing, it goes on from what
  // is chosen, or from the drawing itself.
  const focused = document.hasFocus() && holder.contains(document.activeElement);
  const canvas = svg("svg", {
    id: "canvas",
    role: "img",
    "aria-label": "The Work Process design",
    tabindex: 0,
  });
  const definitions = svg("defs", {});
  const marker = svg("marker", {
    id: "arrow",
    viewBox: "0 0 10 10",
    refX: 10,
    refY: 5,
    markerWidth: 8,
    markerHeight: 8,
    orient: "auto-start-reverse",
  });
  marker.append(svg("path", { d: "M 0 0 L 10 5 L 0 10 z" }));
  definitions.append(marker);
  canvas.append(definitions);
  canvas.addEventListener("click", (event) => {
    if (event.target === canvas) {
      added(pointed(event));
    }
  });
  canvas.addEventListener("mousedown", (event) => {
    if (event.target !== canvas || adding !== undefined || event.button > 1) return;
    panning = {
      left: holder.scrollLeft + event.clientX,
      top: holder.scrollTop + event.clientY,
    };
    holder.classList.add("panning");
  });
  // The keyboard adds where the canvas is seen: the middle of what shows.
  keyed(canvas, () => {
    added({
      x: (holder.scrollLeft + holder.clientWidth / 2) / scale,
      y: (holder.scrollTop + holder.clientHeight / 2) / scale,
    });
  });
  let next: SVGElement = canvas;
  for (const shape of diagram.nodes.toSorted((a, b) => depth(a) - depth(b))) {
    const group = drawShape(shape, diagram);
    next = chosen === shape.id ? group : next;
    canvas.append(group);
  }
  for (const flow of diagram.flows) {
    const line = drawFlow(flow, diagram);
    next = chosen === flow.id ? line : next;
    canvas.append(line);
  }
  const [left, top] = [holder.scrollLeft, holder.scrollTop];
  holder.replaceChildren(canvas);
  sized();
  holder.scrollLeft = left;
  holder.scrollTop = top;
  if (focused) {
    next.focus({ preventScroll: true });
  }
}

/** The kind the palette armed, added at `at`; a boundary is added on its step. */
function added(at: Point): void {
  if (adding === undefined || drawn?.boundaries.includes(adding) === true) {
    return;
  }
  place(adding, at);
  adding = undefined;
  remember();
}

function drawShape(shape: Shape, diagram: Diagram): SVGElement {
  const group = svg("g", {
    class: `shape ${shape.presentation.figure}${chosen === shape.id ? " chosen" : ""}`,
    transform: `translate(${shape.x} ${shape.y})`,
    "data-id": shape.id,
    tabindex: 0,
  });
  const { width, height } = shape;
  if (round(shape)) {
    const radius = Math.min(width, height) / 2;
    group.append(svg("circle", { cx: radius, cy: radius, r: radius }));
    if (shape.presentation.properties.includes("duration")) {
      group.append(svg("circle", { cx: radius, cy: radius, r: radius - 5, class: "inner" }));
    }
  } else if (diamond(shape)) {
    const points = `${width / 2},0 ${width},${height / 2} ${width / 2},${height} 0,${height / 2}`;
    group.append(svg("polygon", { points }));
    const mark = svg("text", { x: width / 2, y: height / 2 + 6, class: "mark" });
    mark.textContent = shape.presentation.glyph;
    group.append(mark);
  } else {
    group.append(svg("rect", { width, height, rx: 10 }));
    const marked = svg("text", { x: 8, y: 16, class: "glyph" });
    marked.textContent = shape.presentation.glyph;
    group.append(marked);
  }
  group.append(caption(shape, diagram));
  const problem = diagram.problems.find((candidate) => candidate.at === shape.id);
  const title = svg("title", {});
  title.textContent = problem === undefined ? shape.kind : `${shape.kind}: ${problem.why}`;
  group.append(title);
  if (problem !== undefined) {
    group.classList.add("refused");
  }
  dragged(group, shape);
  keyed(group, () => {
    // Enter on what is chosen already goes on to its properties.
    const idle = adding === undefined && connecting === undefined;
    if (idle && chosen === shape.id) reach();
    else clicked(shape);
  });
  return group;
}

/** What the step is called, in lines no wider than it, or than an event's room. */
function caption(shape: Shape, diagram: Diagram): SVGElement {
  const { width, height } = shape;
  // An unnamed step is captioned by its identifier.
  const words = shape.name === "" ? shape.id : shape.name;
  // A flow leaves a boundary to its right: the caption stands over that.
  if (shape.presentation.figure === "boundary") {
    const over = svg("text", { x: width + 6, y: height / 2 - 5, class: "beside" });
    over.textContent = words;
    return over;
  }
  const lines = wrapped(words, Math.floor((inside(shape) ? width - 12 : 120) / 7));
  const beside = !inside(shape) && upright(shape, diagram);
  const middle = height / 2 + 4 - (lines.length - 1) * 7;
  const made = svg("text", {
    y: inside(shape) || beside ? middle : height + 14,
    ...(beside && { class: "beside" }),
  });
  for (const [index, line] of lines.entries()) {
    const written = svg("tspan", { x: beside ? width + 8 : width / 2, dy: index === 0 ? 0 : 14 });
    written.textContent = line;
    made.append(written);
  }
  return made;
}

/** The canvas being moved: where it was scrolled to, less where the press was. */
let panning: { readonly left: number; readonly top: number } | undefined;

/** The shape being dragged: where the press was, and whether it moved. */
let dragging:
  | {
    readonly shape: Shape;
    readonly group: SVGElement;
    readonly x: number;
    readonly y: number;
    moved: boolean;
  }
  | undefined;

function dragged(group: SVGElement, shape: Shape): void {
  group.addEventListener("mousedown", (event) => {
    dragging = { shape, group, x: event.clientX, y: event.clientY, moved: false };
    event.stopPropagation();
  });
}

window.addEventListener("mousemove", (event) => {
  if (panning !== undefined) {
    holder.scrollLeft = panning.left - event.clientX;
    holder.scrollTop = panning.top - event.clientY;
  }
  if (dragging === undefined) {
    return;
  }
  const { shape, group } = dragging;
  const dx = event.clientX - dragging.x;
  const dy = event.clientY - dragging.y;
  dragging.moved = dragging.moved || Math.abs(dx) + Math.abs(dy) > 3;
  const [x, y] = [shape.x + dx / scale, shape.y + dy / scale];
  group.setAttribute("transform", `translate(${x} ${y})`);
});

window.addEventListener("mouseup", (event) => {
  panning = undefined;
  holder.classList.remove("panning");
  if (dragging === undefined) {
    return;
  }
  const { shape, moved } = dragging;
  const dx = event.clientX - dragging.x;
  const dy = event.clientY - dragging.y;
  dragging = undefined;
  if (moved) {
    // What was moved is what the keyboard goes on from.
    chosen = shape.id;
    remember();
    redraw({
      edit: "move",
      id: shape.id,
      x: Math.round(shape.x + dx / scale),
      y: Math.round(shape.y + dy / scale),
    });
  } else {
    clicked(shape);
  }
});

function clicked(shape: Shape): void {
  if (adding !== undefined && drawn?.boundaries.includes(adding) === true) {
    attach(adding, shape);
    adding = undefined;
    remember();
    return;
  }
  if (connecting !== undefined) {
    if (connecting.from === undefined) {
      connecting = { from: shape.id };
      tell("Click the step it leads to.");
    } else {
      redraw({ edit: "connect", source: connecting.from, target: shape.id });
      connecting = undefined;
    }
    remember();
    return;
  }
  choose(shape.id);
}

function drawFlow(flow: Flow, diagram: Diagram): SVGElement {
  const points = flow.waypoints.length >= 2 ? flow.waypoints : straight(flow, diagram);
  const line = svg("polyline", {
    points: points.map(([x, y]) => `${x},${y}`).join(" "),
    class: `flow${flow.default ? " default" : ""}${chosen === flow.id ? " chosen" : ""}`,
    "marker-end": "url(#arrow)",
    tabindex: 0,
  });
  line.addEventListener("click", (event) => {
    event.stopPropagation();
    choose(flow.id);
  });
  keyed(line, () => {
    if (chosen === flow.id) reach();
    else choose(flow.id);
  });
  if (flow.condition !== null) {
    const title = svg("title", {});
    title.textContent = flow.condition;
    line.append(title);
  }
  return line;
}

// -- The page ------------------------------------------------------------------

ports.onPick(() => {
  chosen = undefined;
  remember();
  if (drawn !== undefined) draw(drawn);
});

function choose(id: string | undefined): void {
  ports.letGo();
  chosen = id;
  remember();
  if (drawn !== undefined) {
    draw(drawn);
  }
}

function draw(diagram: Diagram): void {
  drawn = diagram;
  drawTools(diagram);
  drawCanvas(diagram);
  ports.drawn();
  properties({ type: "diagram", answer: diagram, chosen, ...ports.told() }, "anew");
}

byId("compile").addEventListener("click", () => {
  host.postMessage({ type: "compile" });
});

/** What the host said of the drawing, shown. */
export function received(message: ToDrawing): void {
  if (message.type === "compiled") {
    tell(`OK: the Work Process unit is written to ${message.folder}.`);
    return;
  }
  if (message.type === "ports" || message.type === "gestured") {
    ports.received(message);
    if (message.type === "ports" && drawn !== undefined) draw(drawn);
    return;
  }
  draw(message.answer);
  const problems = message.answer.problems.length;
  const said = problems === 1 ? "1 problem keeps" : `${problems} problems keep`;
  tell(problems === 0 ? "" : `${said} it from compiling`, problems > 0);
}

/** What the palette armed, or what is being connected, let go of; whether there was any. */
export function disarmed(): boolean {
  const armed = adding !== undefined || connecting !== undefined;
  adding = connecting = undefined;
  remember();
  if (armed && drawn !== undefined) drawTools(drawn);
  if (armed) tell("");
  return armed;
}

/** The page cleared of the drawing, and of what was chosen in it. */
export function cleared(): void {
  drawn =
    chosen =
    adding =
    connecting =
      undefined;
  remember();
  ports.cleared();
  holder.replaceChildren();
  toolbox({ type: "nothing" });
  properties({ type: "nothing", said: "No drawing is open." }, "anew");
}
