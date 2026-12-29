// What is done to the parts of the canvas, whether the mouse or a key asked
// for it: chosen, opened, moved, arranged and pasted.

import * as board from "./board.js";
import * as design from "./design.js";
import { gesture, paste, tell } from "./dom.js";
import type { Point } from "./geometry.js";
import type { Part } from "./model.js";

let chose: () => void = () => {};
/** What is told when the selection changed. */
export function onChoice(told: () => void): void {
  chose = told;
}

let opens: (part: Part) => void = () => {};
/** What opens a part that has an inside: a Work Process, its drawing. */
export function onOpen(told: (part: Part) => void): void {
  opens = told;
}

/** Whether `part` has an inside, and opened where it has. */
export function open(part: Part | undefined): boolean {
  if (part?.kind !== "work-process") return false;
  opens(part);
  return true;
}

export function choose(ids: readonly string[]): void {
  board.select(ids);
  board.draw();
  chose();
}

export function move(by: Point): void {
  if (design.onNodes()) {
    tell("A part stands with its node here: choose its node under Runs on.", true);
    return;
  }
  const parts = design.drawing.parts
    .filter((one) => design.selected.has(one.id))
    .map((one) => ({ id: one.id, x: one.x + by.x, y: one.y + by.y }));
  if (parts.length === 0) return;
  board.shift(by);
  gesture({ move: { parts } });
}

export function arrange(): void {
  if (!design.onNodes()) gesture("arrange");
}

/** Beside what is selected, or in the middle of what is seen. */
export function pasted(): void {
  const parts = design.drawing.parts.filter((one) => design.selected.has(one.id));
  const near = board.middle();
  const x = parts.length > 0 ? Math.min(...parts.map((one) => one.x)) + 40 : near.x;
  const y = parts.length > 0 ? Math.max(...parts.map((one) => one.y)) + 84 : near.y;
  paste([x, y]);
}
