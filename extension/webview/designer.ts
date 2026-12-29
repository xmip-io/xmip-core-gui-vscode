// The cluster designer's page (ADR-0064): the one file on one canvas. The
// Toolbox and the Properties are views of their own, told from here what
// they show (docked.ts). This file joins them and speaks to the host; what
// the file means and what a gesture writes are xmip-lsp's.

import * as acts from "./acts.js";
import * as board from "./board.js";
import * as design from "./design.js";
import { docks, properties, reach, type ToCanvas, toolbox } from "./docked.js";
import { byId, host, publish, revised, tell, themed } from "./dom.js";
import * as drawing from "./drawing.js";
import type { Part } from "./filter.js";
import { hold, place } from "./hand.js";
import * as inplace from "./inplace.js";
import { type Issue, problems } from "./issues.js";
import { keep, keptValue } from "./kept.js";
import * as keys from "./keys.js";
import { same, type Section, type Shown, type Views } from "./model.js";
import { rename, stopNaming } from "./naming.js";
import { seeking } from "./seek.js";
import type { Result } from "./verification.js";

type ToView =
  | Result
  | ToCanvas
  | Exclude<drawing.ToDrawing, { readonly type: "gestured" }>
  | { readonly type: "opened"; readonly id: string; readonly file?: string }
  | { readonly type: "invalidate" }
  | { readonly type: "views"; readonly answer: Views; readonly version: number }
  | {
    readonly type: "gestured";
    readonly selected: readonly string[];
    readonly naming?: string;
  }
  | {
    readonly type: "published";
    readonly nodes: readonly string[];
    readonly directory: string;
  }
  | { readonly type: "filterText"; readonly answer: { readonly text: string }; ticket?: number }
  | { readonly type: "filterStructure"; readonly answer: Part; ticket?: number }
  | { readonly type: "refused"; readonly reason: string };

let views: Views | undefined;
/** The revision the page shows. */
let version = 0;
/** The part whose name is typed over once it is drawn. */
let naming: string | undefined;
/** What is selected once it is drawn. */
let choosing: readonly string[] | undefined;
/** The file's own table the Settings show, in place of what is selected. */
let setting: Section | undefined;

// -- The bar: the scale, the Topology's own, and what else acts on the whole -

function act(id: string, does: () => void): void {
  byId(id).addEventListener("click", does);
}
/** The scale changed of what the page shows: the canvas, or a Work Process opened in place. */
function zoom(factor: number | undefined): void {
  if (inplace.isOpen()) drawing.zoomBy(factor);
  else board.zoomBy(factor);
}
act("zoom-out", () => {
  zoom(1 / 1.1);
});
act("zoom-in", () => {
  zoom(1.1);
});
act("fit", () => {
  zoom(undefined);
});
/** Which way the canvas shows the file. */
let shownAs: Shown = keptValue<Shown>("shown") ?? "design";
/** What is led to once the design is drawn, where the nodes do not show it. */
let leading: Issue | undefined;

/** Show the file as `next`, its design or what runs where. */
function turn(next: Shown): void {
  shownAs = next;
  keep("shown", next);
  turned();
  host.postMessage({ type: "show", shown: next });
}
function turned(): void {
  for (const one of ["design", "nodes"] as const) {
    byId(`show-${one}`).setAttribute("aria-pressed", String(one === shownAs));
  }
  for (const one of ["arrange", "line"]) {
    (byId(one) as HTMLButtonElement).disabled = shownAs === "nodes";
  }
}
act("show-design", () => {
  turn("design");
});
act("show-nodes", () => {
  turn("nodes");
});
turned();
act("arrange", acts.arrange);
act("line", keys.startLine);
act("text", () => host.postMessage({ type: "text" }));
const settings = byId("settings") as HTMLSelectElement;
settings.addEventListener("change", () => {
  set(views === undefined ? undefined : clusterTables(views)[settings.selectedIndex - 1]);
});

/** Show the cluster's own table at `section` in the properties. */
function set(section: Section | undefined): void {
  board.select([]);
  board.draw();
  setting = section;
  inspected(true);
}

/** Go where `one` is put right: its part and the field, or the line of the text. */
function lead(one: Issue): void {
  if (views === undefined) return;
  inplace.leave();
  const table = clusterTables(views).findIndex((section) =>
    same(section, one.section.slice(0, section.length))
  );
  if (one.owner !== undefined && design.shownAs(one.owner) === undefined) {
    leading = one;
    return turn("design");
  }
  if (one.owner !== undefined) {
    acts.choose([one.owner]);
  } else if (table >= 0) {
    settings.selectedIndex = table + 1;
    set(clusterTables(views)[table]);
  } else {
    host.postMessage({ type: "text", line: one.line });
    return;
  }
  reach(one.section, one.key);
}

act("publish", () => {
  const first = design.drawing.issues.find((one) => one.error);
  if (first !== undefined) lead(first);
  else if (views !== undefined) publish();
});

/** The tables of the cluster itself, which no part is drawn for. */
function clusterTables(from: Views): readonly Section[] {
  const cluster = from.views.find((view) => view.kind === "cluster");
  return cluster?.entries.map((entry) => entry.section) ?? [];
}

function drawSettings(from: Views): void {
  const names = from.views.find((view) => view.kind === "cluster")?.entries ?? [];
  const at = settings.selectedIndex;
  settings.hidden = names.length === 0;
  settings.replaceChildren(
    new Option("Settings…", ""),
    ...names.map((entry) => new Option(entry.name)),
  );
  settings.selectedIndex = setting === undefined ? 0 : at;
}

/** The Properties told what is selected; with `show`, they are brought out. */
function inspected(show = false): void {
  if (views === undefined || inplace.isOpen()) return;
  const of = setting === undefined ? {} : { setting };
  properties({ type: "chosen", selected: [...design.selected], ...of }, "more", show);
}

/** The Toolbox and the Properties told of the design, where that is what the page shows. */
function docked(): void {
  if (views === undefined || inplace.isOpen()) return;
  toolbox({ type: "toolbox", of: "design", boxes: views.canvas.toolboxes });
  properties({ type: "design", views, version }, "anew");
  inspected();
}

inplace.onLeave(docked);
docks();

acts.onOpen((part) => {
  if (views !== undefined) inplace.enter(part, views);
});

acts.onChoice(() => {
  setting = undefined;
  settings.selectedIndex = 0;
  inspected();
});

themed();
new ResizeObserver(() => {
  if (!inplace.isOpen()) board.resized();
}).observe(byId("viewport"));

function draw(answer: Views, revision: number): void {
  version = revision;
  revised(version, answer.views.some((view) => view.starts_section === true));
  views = answer;
  byId("title").textContent = answer.named.shown;
  byId("title").title = answer.named.title;
  const empty = answer.canvas.parts.length === 0 && shownAs === "design";
  tell(empty ? "Drag a tool onto the canvas to begin." : "");
  stopNaming();
  if (choosing !== undefined) board.select(choosing);
  choosing = undefined;
  board.show(answer.canvas);
  seeking();
  problems(answer.canvas.issues, lead);
  drawSettings(answer);
  docked();
  if (naming !== undefined) {
    board.focus(naming);
    rename(naming);
  }
  naming = undefined;
  inplace.redrawn(answer);
  const led = leading;
  leading = undefined;
  if (led !== undefined && design.shownAs(led.owner ?? "") !== undefined) lead(led);
}

window.addEventListener("message", (event: MessageEvent<ToView>) => {
  const message = event.data;
  switch (message.type) {
    case "published": {
      const { nodes, directory } = message;
      tell(`Published to ${nodes.join(", ")} in ${directory}.`);
      return;
    }
    case "opened":
      inplace.opened(message.id, message.file);
      return;
    case "diagram":
    case "compiled":
    case "ports":
      inplace.received(message);
      return;
    case "held":
      hold(message.tool);
      return;
    case "pressed":
      if (inplace.isOpen()) drawing.pressed(message.tool, message.how);
      else place(message.tool, message.how);
      return;
    case "chose":
      acts.choose(message.ids);
      return;
    case "entered":
      acts.open(design.part(message.id));
      return;
    // What was asked for in the Properties is answered there.
    case "invalidate":
    case "verification":
    case "filterText":
    case "filterStructure":
      properties(message, "once");
      return;
    case "gestured":
      if (inplace.isOpen()) return inplace.received(message);
      choosing = message.selected;
      naming = message.naming;
      return;
    case "views":
      draw(message.answer, message.version);
      return;
    case "refused":
      choosing = undefined;
      naming = undefined;
      // A part dragged where it may not go is drawn where it was.
      board.restore();
      tell(message.reason, true);
      properties(message, "once");
      return;
    default:
      return message satisfies never;
  }
});

host.postMessage({ type: "ready", shown: shownAs });
