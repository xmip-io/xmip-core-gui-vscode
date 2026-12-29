// What the keys do on the canvas: everything the mouse does, and what a key
// is quicker for.

import * as acts from "./acts.js";
import * as board from "./board.js";
import * as design from "./design.js";
import { reach } from "./docked.js";
import { byId, gesture, tell } from "./dom.js";
import { isDirection, next, step } from "./geometry.js";
import { rename } from "./naming.js";

const viewport = byId("viewport");

let spaceHeld = false;
/** Whether Space is held, which pans. */
export function panning(): boolean {
  return spaceHeld;
}

/** The part a line is being drawn from by the keys. */
let from: string | undefined;

export function stopLining(): void {
  if (from === undefined) return;
  from = undefined;
  board.light(undefined);
}

/** A line drawn by the keys: the parts that take it are walked, and Enter joins. */
export function startLine(): void {
  const part = board.currentPart();
  const takes = part === undefined ? [] : design.takesFrom(part.id);
  if (part === undefined || takes.length === 0) {
    tell("Select a part a line can be drawn from.", true);
    return;
  }
  from = part.id;
  board.light(takes, part.id);
  const near = next(taking(part.id), part, "ArrowRight") ?? taking(part.id)[0];
  if (near === undefined) {
    stopLining();
    tell("Nothing on the canvas takes a line from it yet.", true);
    return;
  }
  board.focus(near.id);
  tell(`A line from ${part.name}: arrows choose where it goes, Enter joins, Escape leaves it.`);
}

function taking(id: string) {
  const takes = design.takesFrom(id);
  return design.drawing.parts.filter((one) => takes.includes(one.kind) && one.id !== id);
}

function onLine(): string | undefined {
  return [...board.links].find(([, link]) => link.contains(document.activeElement))?.[0];
}

function walked(event: KeyboardEvent): boolean {
  const key = event.key;
  if (!isDirection(key)) return false;
  if (event.ctrlKey || event.metaKey) {
    const { x, y } = step(key, event.shiftKey ? 50 : 10);
    acts.move({ x, y });
    return true;
  }
  const now = board.currentPart();
  const parts = from === undefined ? design.drawing.parts : taking(from);
  const to = now === undefined ? parts[0] : next(parts, now, key);
  if (to === undefined) return true;
  if (from !== undefined) board.focus(to.id);
  else {
    acts.choose(event.shiftKey ? [...design.selected, to.id] : [to.id]);
    board.focus(to.id);
  }
  return true;
}

const commanded: Readonly<Record<string, () => void>> = {
  a: () => {
    acts.choose(design.drawing.parts.map((one) => one.id));
  },
  c: design.copy,
  v: acts.pasted,
  x: () => {
    if (design.selected.size === 0) return;
    design.copy();
    design.remove();
  },
  "0": () => {
    board.zoomBy(undefined);
  },
};

const plain: Readonly<Record<string, () => void>> = {
  F2: () => {
    const id = [...design.selected][0] ?? board.currentPart()?.id;
    if (id === undefined) return;
    if (design.line(id) === undefined) rename(id);
    else entered();
  },
  Delete: design.remove,
  Backspace: design.remove,
  Escape: () => {
    if (from === undefined) acts.choose([]);
    else stopLining();
    tell("");
  },
  Home: () => {
    board.zoomBy(undefined);
  },
  "+": () => {
    board.zoomBy(1.1);
  },
  "-": () => {
    board.zoomBy(1 / 1.1);
  },
  a: acts.arrange,
  l: startLine,
  o: () => {
    if (!acts.open(board.currentPart())) tell("Select a Work Process to open its drawing.", true);
  },
};

export function entered(): void {
  const now = board.currentPart();
  if (from !== undefined && now !== undefined) {
    const start = from;
    stopLining();
    gesture({ connect: { from: start, to: now.id } });
    return;
  }
  const frame = document.activeElement instanceof SVGElement
    ? document.activeElement.dataset["frame"]
    : undefined;
  const id = onLine() ?? frame ?? now?.id;
  if (id === undefined) return;
  acts.choose([id]);
  reach();
}

viewport.addEventListener("keydown", (event) => {
  const act = event.ctrlKey || event.metaKey
    ? commanded[event.key.toLowerCase()]
    : event.altKey
    ? undefined
    : plain[event.key];
  if (event.key === " ") {
    spaceHeld = true;
    event.preventDefault();
  } else if (event.key === "Enter") {
    event.preventDefault();
    entered();
  } else if (walked(event) || act !== undefined) {
    event.preventDefault();
    event.stopPropagation();
    act?.();
  }
});
window.addEventListener("keyup", (event) => {
  if (event.key === " ") spaceHeld = false;
});
window.addEventListener("blur", () => {
  spaceHeld = false;
});
