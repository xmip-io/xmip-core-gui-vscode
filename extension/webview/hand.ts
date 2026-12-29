// What the mouse does on the canvas, sent to the server as the gesture it
// was: a tool let go, parts moved or taken to a node, a line drawn or led
// elsewhere. Everything it does the keys do too (keys.ts).

import { choose, move, open } from "./acts.js";
import * as board from "./board.js";
import * as design from "./design.js";
import { carried, carries, front, reach } from "./docked.js";
import { byId, gesture, svg, tell } from "./dom.js";
import { type Point, under, within } from "./geometry.js";
import * as keys from "./keys.js";
import type { Part, Tool } from "./model.js";
import { rename } from "./naming.js";

const viewport = byId("viewport");
/** How far the pointer goes before a press is a drag. */
const still = 4;

function toggle(id: string): void {
  const kept = [...design.selected].filter((one) => one !== id);
  choose(design.selected.has(id) ? kept : [...kept, id]);
}

// -- A tool dragged from its toolbox ----------------------------------------

let held: Tool | undefined;

/** `tool` dragged in the Toolbox: the parts that take it are lit; none ends it. */
export function hold(tool: Tool | undefined): void {
  held = tool;
  board.light(tool?.takes);
  if (tool === undefined) board.aim(undefined);
}

function taker(at: Point, takes: readonly string[], but?: string): string | undefined {
  const found = under(design.drawing.parts, at);
  return found !== undefined && takes.includes(found.kind) && found.id !== but
    ? found.id
    : undefined;
}

viewport.addEventListener("dragover", (event) => {
  if (!carries(event, "design")) return;
  event.preventDefault();
  board.aim(taker(board.pointed(event), held?.takes ?? []));
});
viewport.addEventListener("drop", (event) => {
  const tool = carried(event, "design");
  hold(undefined);
  if (tool === undefined) return;
  event.preventDefault();
  // The keyboard goes on from what was let go, not from the Toolbox.
  front();
  const at = board.pointed(event);
  const on = taker(at, tool.takes);
  gesture({ drop: { tool: tool.tool, at: [at.x, at.y], ...(on !== undefined && { on }) } });
});

// -- The keys to a tool: beside the one part selected, or in the middle -----

/** `tool` pressed in the Toolbox: made without dragging it. */
export function place(tool: Tool, how: "click" | "double" | "key"): void {
  if (how === "click") return tell(`Drag ${tool.label} onto the canvas, or double-click it.`);
  front();
  const only = design.selected.size === 1 ? design.part([...design.selected][0]) : undefined;
  if (only !== undefined && tool.takes.includes(only.kind)) {
    gesture({ drop: { tool: tool.tool, on: only.id, at: [only.x, only.y] } });
  } else {
    const { x, y } = board.middle();
    gesture({ drop: { tool: tool.tool, at: [x, y] } });
  }
}

// -- The pointer on the canvas ----------------------------------------------

/** What a press became: called as the pointer goes, and as it is let go. */
interface Drag {
  readonly go: (at: Point, event: PointerEvent) => void;
  readonly end: (at: Point, event: PointerEvent) => void;
}
let drag: Drag | undefined;

function straight(from: Point, to: Point): string {
  return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
}

/** The parts selected going with the pointer, their lines straight until the server draws them. */
function moving(from: Point): Drag {
  const parts = design.drawing.parts.filter((one) => design.selected.has(one.id));
  const moved = new Map(parts.map((one) => [one.id, one]));
  const lines = design.drawing.lines.filter((one) => moved.has(one.from) || moved.has(one.to));
  const where = (id: string, by: Point): Point => {
    const one = design.part(id);
    const own = moved.has(id) ? by : { x: 0, y: 0 };
    return { x: (one?.x ?? 0) + own.x, y: (one?.y ?? 0) + own.y };
  };
  return {
    go: (at) => {
      const by = { x: at.x - from.x, y: at.y - from.y };
      if (design.onNodes()) board.aimFrame(design.nodeAt(at));
      for (const one of parts) {
        const { x, y } = where(one.id, by);
        board.nodes.get(one.id)?.setAttribute("transform", `translate(${x} ${y})`);
      }
      for (const one of lines) {
        const way = straight(where(one.from, by), where(one.to, by));
        for (const path of board.links.get(one.id)?.querySelectorAll("path") ?? []) {
          path.setAttribute("d", way);
        }
      }
    },
    end: (at) => {
      if (design.onNodes()) return ran(parts, design.nodeAt(at)?.node);
      move({ x: at.x - from.x, y: at.y - from.y });
    },
  };
}

/** `parts` let go in the frame of `node`, none's where it is empty: they run there. */
function ran(parts: readonly Part[], node: string | undefined): void {
  board.aimFrame(undefined);
  if (node === undefined) {
    board.draw();
    tell("Let a part go in the frame of the node that is to run it.", true);
  } else design.run(parts, node);
}

/** A line from `from` to the pointer, let go on a part of the kinds `takes`. */
function lining(
  from: Point,
  takes: readonly string[],
  but: string,
  drawn: (to: string) => void,
): Drag {
  const way = svg("path", { class: "drawn-line", d: straight(from, from) });
  board.overlay.append(way);
  board.light(takes, but);
  return {
    go: (at) => {
      way.setAttribute("d", straight(from, at));
      board.aim(taker(at, takes, but));
    },
    end: (at) => {
      way.remove();
      board.light(undefined);
      board.aim(undefined);
      const to = taker(at, takes, but);
      if (to !== undefined) drawn(to);
      else tell("Nothing there takes the line.", true);
    },
  };
}

function marking(from: Point, kept: readonly string[]): Drag {
  const box = svg("rect", { class: "marquee" });
  board.overlay.append(box);
  return {
    go: (at) => {
      box.setAttribute("x", String(Math.min(from.x, at.x)));
      box.setAttribute("y", String(Math.min(from.y, at.y)));
      box.setAttribute("width", String(Math.abs(at.x - from.x)));
      box.setAttribute("height", String(Math.abs(at.y - from.y)));
    },
    end: (at) => {
      box.remove();
      const found = within(design.drawing.parts, from, at).map((one) => one.id);
      choose([...new Set([...kept, ...found])]);
    },
  };
}

function panning(event: PointerEvent): Drag {
  const [left, top] = [viewport.scrollLeft + event.clientX, viewport.scrollTop + event.clientY];
  viewport.classList.add("panning");
  return {
    go: (_at, now) => {
      viewport.scrollLeft = left - now.clientX;
      viewport.scrollTop = top - now.clientY;
    },
    end: () => {
      viewport.classList.remove("panning");
    },
  };
}

/** What a press at `event` would become if the pointer goes on. */
function pressed(event: PointerEvent, at: Point): Drag {
  if (event.button === 1 || keys.panning()) return panning(event);
  const target = event.target as Element;
  const end = target.closest<SVGElement>(".line-end")?.dataset["end"];
  const line = design.line([...design.selected][0]);
  if (end !== undefined && line !== undefined) {
    const stays = end === "from" ? line.to : line.from;
    const kept = design.part(stays);
    const from = kept === undefined ? at : { x: kept.x, y: kept.y };
    return lining(from, design.takesFrom(stays), stays, (to) => {
      gesture({ retarget: { line: line.id, end, to } });
    });
  }
  const part = under(design.drawing.parts, at);
  const handle = target.closest(".edge-handle");
  if (part !== undefined && handle !== null) {
    return lining(at, design.takesFrom(part.id), part.id, (to) => {
      gesture({ connect: { from: part.id, to } });
    });
  }
  if (part === undefined) return marking(at, event.shiftKey ? [...design.selected] : []);
  if (!design.selected.has(part.id)) choose([part.id]);
  return moving(at);
}

/** What is at the pointer: a part, a line or a frame's name. */
function hit(event: MouseEvent): string | undefined {
  const part = under(design.drawing.parts, board.pointed(event));
  if (part !== undefined) return part.id;
  const target = event.target as Element;
  const frame = target.closest<SVGElement>("[data-frame]")?.dataset["frame"];
  if (frame !== undefined) return frame;
  return [...board.links].find(([, link]) => link.contains(target))?.[0];
}

viewport.addEventListener("pointerdown", (event) => {
  // A press on the scroll bars is theirs.
  if (event.button > 1 || !(event.target instanceof SVGElement)) return;
  event.preventDefault();
  viewport.focus({ preventScroll: true });
  const start = { x: event.clientX, y: event.clientY };
  const at = board.pointed(event);
  drag?.end(at, event);
  drag = undefined;
  keys.stopLining();
  const go = (now: PointerEvent): void => {
    if (Math.hypot(now.clientX - start.x, now.clientY - start.y) >= still) {
      drag ??= pressed(event, at);
    }
    drag?.go(board.pointed(now), now);
  };
  const done = (now: PointerEvent): void => {
    viewport.removeEventListener("pointermove", go);
    viewport.removeEventListener("pointerup", done);
    viewport.removeEventListener("pointercancel", gone);
    const was = drag;
    drag = undefined;
    if (was !== undefined) return was.end(board.pointed(now), now);
    if (event.button === 0) clicked(event);
  };
  const gone = (now: PointerEvent): void => {
    done(now);
    board.draw();
  };
  viewport.setPointerCapture(event.pointerId);
  viewport.addEventListener("pointermove", go);
  viewport.addEventListener("pointerup", done);
  viewport.addEventListener("pointercancel", gone);
});

/** How soon, in milliseconds, a second press on the same is a double-click. */
const soon = 500;
/** What was pressed last, and when. */
let last: { readonly id: string; readonly at: number } | undefined;

/**
 * A press that went nowhere. A press draws the canvas anew, and the browser
 * tells no double-click where what was pressed first is gone, so it is told here.
 */
function clicked(event: PointerEvent): void {
  const id = hit(event);
  const more = event.shiftKey || event.ctrlKey || event.metaKey;
  const again = !more && id !== undefined && last?.id === id && event.timeStamp - last.at < soon;
  last = again || more || id === undefined ? undefined : { id, at: event.timeStamp };
  if (again) return twice(id);
  if (id === undefined) {
    if (!more) choose([]);
  } else if (more) {
    toggle(id);
  } else {
    choose([id]);
    board.focus(id);
  }
}

/** `id` double-clicked: a Work Process opened, a name typed over, a line's properties reached. */
function twice(id: string): void {
  if (open(design.part(id))) return;
  if (design.line(id) === undefined) rename(id);
  else reach();
}

// Brought to the front, the canvas has the keyboard.
window.addEventListener("focus", () => {
  if (document.activeElement === document.body) viewport.focus({ preventScroll: true });
});

viewport.addEventListener("wheel", (event) => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  board.zoomBy(event.deltaY < 0 ? 1.1 : 1 / 1.1, board.pointed(event));
}, { passive: false });
