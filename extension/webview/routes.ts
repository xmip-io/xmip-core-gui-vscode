// The Route view (ADR-0064): a Xmip Application held as a section of the
// cluster's cluster.xmip, its routes drawn as the graph xmip-lsp sends, and
// the chosen Subscription's filter edited as rows (filter.ts). It holds no
// rule: what may route where, which operators and kinds exist, what each
// step is called, where a node stands, what a filter's text is and whether
// a row reads all come from the server, and the TOML is only ever written
// there. A filter's text is one line of Xmip's expression language
// (ADR-0066); the rows are a view of it, and "As text" shows that line.

import { button, choice, edit as editFile, host, html, keyed, svg, tell } from "./dom.js";
import { type Editing, everything, type Part, part } from "./filter.js";
import { forgetInput, keep, keptInput, keptValue } from "./kept.js";

interface RouteNode {
  readonly id: string;
  readonly kind: string;
  /** What a person calls its kind, as the server names it. */
  readonly title: string;
  readonly name: string;
  readonly target: boolean;
  /** Whether it takes large Messages, as the server decides it. */
  readonly large: boolean;
  readonly filter?: Part;
  readonly summary?: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
interface RouteEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: string;
}
export interface Routes {
  readonly application: string;
  readonly nodes: readonly RouteNode[];
  readonly edges: readonly RouteEdge[];
  readonly problems: readonly string[];
  readonly operators: readonly string[];
  readonly kinds: readonly string[];
  /** What a node's `large` means: the tooltip of the mark drawn on it. */
  readonly large_meaning: string;
  readonly width: number;
  readonly height: number;
}

/** What the view keeps while the page is hidden (kept.ts). */
interface Kept {
  readonly application: string;
  readonly selected: string | undefined;
  readonly working: Part | undefined;
  readonly dirty: boolean;
}

const restored = keptValue<Kept>("routes");
let routes: Routes | undefined;
/** The Application shown, by its name. */
let application = restored?.application;
/** The Subscription being edited, by its node's id. */
let selected = restored?.selected;
/** Its filter as the developer is changing it, not yet applied. */
let working = restored?.working;
/** Whether `working` differs from what the document says. */
let dirty = restored?.dirty ?? false;
let text: HTMLTextAreaElement | undefined;
let targets: HTMLSelectElement | undefined;
let canvas: SVGElement | undefined;
let side: HTMLElement | undefined;

/** What is chosen and being changed, kept while the page is hidden. */
function remember(): void {
  const kept: Kept | undefined = application === undefined
    ? undefined
    : { application, selected, working, dirty };
  keep("routes", kept);
}

/** One of the Application's own edits, made to its section. */
function edit(change: object): void {
  editFile({ application: { application: application ?? "", edit: change } });
}

function node(id: string | undefined): RouteNode | undefined {
  return routes?.nodes.find((candidate) => candidate.id === id);
}

/** The filter of the Subscription `id`, as a working copy of its own. */
function workingCopy(id: string | undefined): Part | undefined {
  const filter = node(id)?.filter;
  return filter === undefined ? undefined : structuredClone(filter);
}

/** Draw `shown` into `container`, keeping the chosen Subscription when it is still there. */
export function showRoutes(container: HTMLElement, shown: Routes): void {
  if (application !== shown.application) {
    selected = undefined;
    dirty = false;
  }
  application = shown.application;
  routes = shown;
  if (node(selected) === undefined) {
    selected = undefined;
  }
  if (!dirty) {
    working = workingCopy(selected);
  }
  remember();

  const bar = html("div", undefined, "bar");
  canvas = svg("svg", { id: "canvas", role: "img", "aria-label": "The Application's routes" });
  side = html("aside");
  side.id = "side";
  const drawing = html("div", undefined, "drawing");
  drawing.append(canvas, side);
  container.replaceChildren(bar, drawing);

  drawBar(bar, shown.application);
  tell(shown.problems.join(" · "), shown.problems.length > 0);
  draw();
  asText();
}

/** The server's text for the rows being edited. */
export function filterTextAnswered(answer: string): void {
  if (text !== undefined) {
    text.value = answer;
  }
  tell(routes?.problems.join(" · ") ?? "", (routes?.problems.length ?? 0) > 0);
}

/** The server's rows for the text the developer typed. */
export function filterStructureAnswered(answer: Part): void {
  working = answer;
  structural();
}

// -- The toolbar: add what the Application declares -------------------------

function drawBar(bar: HTMLElement, shown: string): void {
  const adds: Readonly<Record<string, string>> = {
    "Receive Location": "add-receive-location",
    "Work Process": "add-work-process",
    "Send Port": "add-send-port",
  };
  const kind = choice(Object.keys(adds), "Receive Location", () => {});
  const named = `routes.${shown}.declare`;
  const name = keptInput(named);
  name.placeholder = "name";
  const add = button("Add", () => {
    edit({ [adds[kind.value] ?? ""]: { name: name.value } });
    name.value = "";
    forgetInput(named);
  });

  const subscribing = `routes.${shown}.subscription`;
  const id = keptInput(subscribing);
  id.placeholder = "Subscription id";
  targets = html("select");
  const subscribe = button("Add Subscription", () => {
    edit({ "add-subscription": { id: id.value, target: targets?.value ?? "" } });
    id.value = "";
    forgetInput(subscribing);
  });

  bar.append(html("span", "Declare", "label"), kind, name, add);
  bar.append(html("span", "Route", "label"), id, html("span", "to"), targets, subscribe);
}

/** A destination as a list names it, saying whether it takes large Messages. */
function destination(target: RouteNode): string {
  return `${target.title} ${target.name}${target.large ? " · takes large Messages" : ""}`;
}

function drawTargets(): void {
  if (targets === undefined || routes === undefined) {
    return;
  }
  const chosen = targets.value;
  const reachable = routes.nodes.filter((candidate) => candidate.target);
  targets.replaceChildren(...reachable.map((target) => new Option(destination(target), target.id)));
  if (reachable.some((target) => target.id === chosen)) {
    targets.value = chosen;
  }
}

// -- The canvas: the routes as the server laid them out ---------------------

function drawCanvas(): void {
  if (canvas === undefined || routes === undefined) {
    return;
  }
  canvas.replaceChildren();
  canvas.setAttribute("width", String(routes.width));
  canvas.setAttribute("height", String(routes.height));

  const arrow = svg("marker", {
    id: "arrow",
    viewBox: "0 0 10 10",
    refX: 10,
    refY: 5,
    markerWidth: 7,
    markerHeight: 7,
    orient: "auto-start-reverse",
  });
  arrow.append(svg("path", { d: "M 0 0 L 10 5 L 0 10 z", class: "arrowhead" }));
  const definitions = svg("defs", {});
  definitions.append(arrow);
  canvas.append(definitions);

  for (const edge of routes.edges) {
    const from = node(edge.from);
    const to = node(edge.to);
    if (from === undefined || to === undefined) {
      continue;
    }
    const x1 = from.x + from.width;
    const y1 = from.y + from.height / 2;
    const x2 = to.x;
    const y2 = to.y + to.height / 2;
    const middle = (x1 + x2) / 2;
    canvas.append(
      svg("path", {
        d: `M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`,
        class: `edge ${edge.kind}`,
        "marker-end": "url(#arrow)",
      }),
    );
  }

  for (const drawn of routes.nodes) {
    canvas.append(box(drawn));
  }
}

function box(drawn: RouteNode): SVGElement {
  const chosen = drawn.id === selected;
  const reachable = selected !== undefined && drawn.target;
  const marks = `${chosen ? " selected" : ""}${reachable ? " reachable" : ""}`;
  const group = svg("g", {
    class: `node ${drawn.kind}${marks}${drawn.large ? " large" : ""}`,
    tabindex: 0,
  });
  group.append(
    svg("rect", { x: drawn.x, y: drawn.y, width: drawn.width, height: drawn.height, rx: 6 }),
  );
  const caption = svg("text", { x: drawn.x + 10, y: drawn.y + 17, class: "caption" });
  caption.textContent = drawn.title;
  const name = svg("text", { x: drawn.x + 10, y: drawn.y + 36, class: "name" });
  name.textContent = drawn.name;
  group.append(caption, name);

  if (drawn.summary !== undefined) {
    const summary = svg("text", { x: drawn.x + 10, y: drawn.y + 54, class: "summary" });
    const short = drawn.summary.length > 32 ? `${drawn.summary.slice(0, 31)}…` : drawn.summary;
    summary.textContent = short;
    const full = svg("title", {});
    full.textContent = drawn.summary;
    group.append(summary, full);
  }

  // Said on the box in words, and what it means on hover: the switch's
  // meaning as the server gives it (ADR-0018, amendment 2026-12-03).
  if (drawn.large) {
    const mark = svg("text", { x: drawn.x + 10, y: drawn.y + 54, class: "large" });
    mark.textContent = "takes large Messages";
    const meaning = svg("title", {});
    meaning.textContent = routes?.large_meaning ?? "";
    group.append(mark, meaning);
  }

  const act = (): void => {
    clicked(drawn);
  };
  group.addEventListener("click", act);
  keyed(group, act);
  return group;
}

/** A Subscription is chosen; with one chosen, a target routes it there. */
function clicked(drawn: RouteNode): void {
  if (drawn.filter !== undefined) {
    select(drawn.id);
  } else if (drawn.target && selected !== undefined) {
    const subscription = node(selected);
    if (subscription !== undefined) {
      edit({ connect: { subscription: subscription.name, target: drawn.id } });
    }
  }
}

function select(id: string | undefined): void {
  selected = id;
  working = workingCopy(id);
  dirty = false;
  remember();
  draw();
  asText();
}

// -- The side: the chosen Subscription and its filter -----------------------

function drawSide(): void {
  if (side === undefined) {
    return;
  }
  side.replaceChildren();
  const subscription = node(selected);
  if (subscription === undefined || routes === undefined) {
    side.append(
      html(
        "p",
        "Choose a Subscription to edit its filter. With one chosen, click a Work Process, "
          + "a Send Port Group or a Send Port to route it there.",
        "hint",
      ),
    );
    return;
  }

  side.append(html("h2", `Subscription ${subscription.name}`));
  const routed = routes.edges.find(
    (edge) => edge.from === subscription.id && edge.kind === "routes",
  );
  const destinations = routes.nodes.filter((candidate) => candidate.target);
  const to = html("select");
  for (const target of destinations) {
    to.append(new Option(destination(target), target.id, false, target.id === routed?.to));
  }
  to.addEventListener("change", () => {
    edit({ connect: { subscription: subscription.name, target: to.value } });
  });
  const routing = html("label", "Routes to ");
  routing.append(to);
  side.append(routing, html("h3", "Filter"));

  const editing: Editing = { operators: routes.operators, kinds: routes.kinds, structural, typed };
  side.append(
    part(working ?? everything(), (replaced) => {
      working = replaced ?? everything();
      structural();
    }, editing),
  );

  const apply = button("Apply filter", () => {
    dirty = false;
    remember();
    edit({ "set-filter": { subscription: subscription.name, filter: working ?? everything() } });
  });
  apply.disabled = !dirty;
  const revert = button("Revert", () => {
    select(selected);
  });
  revert.disabled = !dirty;
  const actions = html("div", undefined, "actions");
  actions.append(apply, revert);
  side.append(actions);

  side.append(html("h3", "As text"));
  text = html("textarea");
  text.rows = 2;
  text.placeholder = "MessageType = 'Order' and not Amount > 1000";
  text.spellcheck = false;
  const read = button("Read text", () => {
    host.postMessage({ type: "filterStructure", filter: text?.value ?? "" });
  });
  side.append(text, read);
}

/** A change that adds, removes or moves a part: draw the side again. */
function structural(): void {
  dirty = true;
  remember();
  drawSide();
  asText();
}

/** A change inside a row: the text follows, the rows stay as they are. */
function typed(): void {
  dirty = true;
  remember();
  for (const each of side?.querySelectorAll<HTMLButtonElement>(".actions button") ?? []) {
    each.disabled = false;
  }
  asText();
}

function asText(): void {
  if (working !== undefined) {
    host.postMessage({ type: "filterText", structure: working });
  }
}

function draw(): void {
  drawTargets();
  drawCanvas();
  drawSide();
}
