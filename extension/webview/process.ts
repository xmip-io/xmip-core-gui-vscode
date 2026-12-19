// The Work Process designer's webview (ADR-0066, amendment 2026-10-22): a
// BPMN 2.0 design drawn in SVG from what xmip-lsp answers (events as
// circles, tasks as rounded rectangles with a glyph, gateways as diamonds,
// a subprocess as a dashed frame, flows through their waypoints) with a
// palette, dragging, connecting and a properties panel (properties.ts). It
// holds no rule: which kinds exist, where a shape stands, what an edit does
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
} from "./diagram.js";
import { button, byId, edit, host, keyed, svg, tell } from "./dom.js";
import { keep, keptValue } from "./kept.js";
import { drawProperties } from "./properties.js";

type ToView =
  | { readonly type: "diagram"; readonly answer: Diagram }
  | { readonly type: "compiled"; readonly folder: string }
  | { readonly type: "refused"; readonly reason: string };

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

const palette = byId("palette");
const holder = byId("canvas-holder");

const restored = keptValue<Kept>("process");
let drawn: Diagram | undefined;
/** What is chosen: a step or a flow, by its identifier. */
let chosen = restored?.chosen;
/** The kind the palette armed, added where the canvas is clicked next. */
let adding = restored?.adding;
/** Connecting, once Connect is pressed. */
let connecting = restored?.connecting;

/** What is chosen, armed or being connected, kept while the page is hidden. */
function remember(): void {
  const kept: Kept = { chosen, adding, connecting };
  keep("process", kept);
}

// -- The palette ---------------------------------------------------------------

function drawPalette(diagram: Diagram): void {
  palette.replaceChildren();
  for (const [kind, words] of diagram.kinds) {
    const armed = button(words, () => {
      adding = adding === kind ? undefined : kind;
      connecting = undefined;
      remember();
      tell(adding === undefined ? "" : arming(diagram, kind));
      drawPalette(diagram);
    });
    armed.className = adding === kind ? "armed" : "";
    palette.append(armed);
  }
  const connect = button("Connect", () => {
    connecting = connecting === undefined ? {} : undefined;
    adding = undefined;
    remember();
    tell(connecting === undefined ? "" : "Click the step a flow starts from.");
    drawPalette(diagram);
  });
  connect.className = connecting === undefined ? "" : "armed";
  palette.append(connect);
}

function arming(diagram: Diagram, kind: string): string {
  return diagram.boundaries.includes(kind)
    ? "Click the task or subprocess it is attached to."
    : "Click the canvas where it goes.";
}

// -- The canvas ----------------------------------------------------------------

function drawCanvas(diagram: Diagram): void {
  // Drawn again while the keyboard is in the drawing, it goes on from what
  // is chosen, or from the drawing itself.
  const focused = holder.contains(document.activeElement);
  const canvas = svg("svg", {
    id: "canvas",
    width: Math.max(diagram.width, 600),
    height: Math.max(diagram.height, 400),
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
      const at = canvas.getBoundingClientRect();
      added(event.clientX - at.left, event.clientY - at.top);
    }
  });
  // The keyboard adds where the canvas is seen: the middle of what shows.
  keyed(canvas, () => {
    const at = canvas.getBoundingClientRect();
    const seen = holder.getBoundingClientRect();
    const x = (Math.max(at.left, seen.left) + Math.min(at.right, seen.right)) / 2;
    const y = (Math.max(at.top, seen.top) + Math.min(at.bottom, seen.bottom)) / 2;
    added(x - at.left, y - at.top);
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
  holder.replaceChildren(canvas);
  if (focused) {
    next.focus();
  }
}

/** The kind the palette armed, added at `x`, `y`; a boundary is added on its step. */
function added(x: number, y: number): void {
  if (adding === undefined || drawn?.boundaries.includes(adding) === true) {
    return;
  }
  edit({ edit: "add", kind: adding, x, y });
  adding = undefined;
  remember();
}

function drawShape(shape: Shape, diagram: Diagram): SVGElement {
  const group = svg("g", {
    class: `shape ${shape.presentation.figure}${chosen === shape.id ? " chosen" : ""}`,
    transform: `translate(${shape.x} ${shape.y})`,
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
  const caption = svg("text", { x: width / 2, y: inside(shape) ? height / 2 + 4 : height + 14 });
  // An unnamed step is captioned by its identifier.
  caption.textContent = shape.name === "" ? shape.id : shape.name;
  group.append(caption);
  const problem = diagram.problems.find((candidate) => candidate.at === shape.id);
  const title = svg("title", {});
  title.textContent = problem === undefined ? shape.kind : `${shape.kind}: ${problem.why}`;
  group.append(title);
  if (problem !== undefined) {
    group.classList.add("refused");
  }
  dragged(group, shape);
  keyed(group, () => {
    clicked(shape);
  });
  return group;
}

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
  if (dragging === undefined) {
    return;
  }
  const { shape, group } = dragging;
  const dx = event.clientX - dragging.x;
  const dy = event.clientY - dragging.y;
  dragging.moved = dragging.moved || Math.abs(dx) + Math.abs(dy) > 3;
  group.setAttribute("transform", `translate(${shape.x + dx} ${shape.y + dy})`);
});

window.addEventListener("mouseup", (event) => {
  if (dragging === undefined) {
    return;
  }
  const { shape, moved } = dragging;
  const dx = event.clientX - dragging.x;
  const dy = event.clientY - dragging.y;
  dragging = undefined;
  if (moved) {
    edit({ edit: "move", id: shape.id, x: Math.round(shape.x + dx), y: Math.round(shape.y + dy) });
  } else {
    clicked(shape);
  }
});

function clicked(shape: Shape): void {
  if (adding !== undefined && drawn?.boundaries.includes(adding) === true) {
    const x = shape.x + shape.width - 18;
    const y = shape.y + shape.height - 18;
    edit({ edit: "add", kind: adding, x, y, attached: shape.id });
    adding = undefined;
    remember();
    return;
  }
  if (connecting !== undefined) {
    if (connecting.from === undefined) {
      connecting = { from: shape.id };
      tell("Click the step it leads to.");
    } else {
      edit({ edit: "connect", source: connecting.from, target: shape.id });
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
    choose(flow.id);
  });
  if (flow.condition !== null) {
    const title = svg("title", {});
    title.textContent = flow.condition;
    line.append(title);
  }
  return line;
}

// -- The page ------------------------------------------------------------------

function choose(id: string | undefined): void {
  chosen = id;
  remember();
  if (drawn !== undefined) {
    draw(drawn);
  }
}

function draw(diagram: Diagram): void {
  drawn = diagram;
  byId("title").textContent = `Xmip Work Process ${diagram.process}`;
  drawPalette(diagram);
  drawCanvas(diagram);
  drawProperties(diagram, chosen);
}

byId("compile").addEventListener("click", () => {
  host.postMessage({ type: "compile" });
});

window.addEventListener("message", (event: MessageEvent<ToView>) => {
  const message = event.data;
  switch (message.type) {
    case "diagram": {
      draw(message.answer);
      const problems = message.answer.problems.length;
      tell(problems === 0 ? "" : `${problems} problems keep it from compiling`, problems > 0);
      return;
    }
    case "compiled":
      tell(`OK: the Work Process unit is written to ${message.folder}.`);
      return;
    case "refused":
      tell(`REFUSED: ${message.reason}`, true);
      return;
    default:
      return message satisfies never;
  }
});

host.postMessage({ type: "ready" });
