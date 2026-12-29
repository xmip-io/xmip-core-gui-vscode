// A Work Process opened in place: its drawing where the canvas was, in the
// same page, and the way back at the top. The drawing is the Work Process
// designer's own (drawing.ts), as in an editor of its own.

import * as board from "./board.js";
import * as design from "./design.js";
import { byId, host, openProcess, tell } from "./dom.js";
import * as drawing from "./drawing.js";
import { keep, keptText } from "./kept.js";
import { entryAt, type Part, type Views } from "./model.js";

/** The part of the design that is open. */
let open = keptText("open");
/** Whether the host was asked for it, on this page. */
let asked = false;
/** What it is, as the host is told it. */
let told: object | undefined;

export function isOpen(): boolean {
  return open !== undefined;
}

let left: () => void = () => {};
/** What is told when the canvas is back. */
export function onLeave(told: () => void): void {
  left = told;
}

function shown(how: "canvas" | "drawing" | "undrawn"): void {
  document.body.classList.toggle("inside", how !== "canvas");
  document.body.classList.toggle("undrawn", how === "undrawn");
}

/** Open `part`, a Work Process of `views`, in place. */
export function enter(part: Part, views: Views): void {
  open = part.of ?? part.id;
  keep("open", open);
  asked = true;
  const units = part.sections.map((at) =>
    entryAt(views, at)?.fields.find((field) => field.key.join(".") === "unit")?.plain
  );
  const unit = units.find((one) => one !== undefined);
  told = {
    id: open,
    name: part.name,
    ...(unit !== undefined && { unit }),
    ...(part.drawing !== undefined && { drawing: part.drawing }),
  };
  byId("inside").textContent = part.name;
  openProcess("open", told);
}

/** Back to the canvas, the Work Process selected on it. */
export function leave(): void {
  if (open === undefined) return;
  const was = open;
  open = told = undefined;
  keep("open", undefined);
  drawing.cleared();
  shown("canvas");
  host.postMessage({ type: "leave" });
  tell("");
  board.resized();
  const id = design.shownAs(was);
  if (id !== undefined) board.focus(id);
  left();
}

/** The design was drawn anew: what is open is still in it, or is left. */
export function redrawn(views: Views): void {
  byId("leave").textContent = views.named.shown;
  if (open === undefined) return;
  const id = design.shownAs(open);
  const part = design.part(id);
  if (part === undefined) return leave();
  byId("inside").textContent = part.name;
  if (!asked) enter(part, views);
}

/** The host opened `id`, drawn in `file`, or found no drawing of it. */
export function opened(id: string, file: string | undefined): void {
  if (id !== open) return;
  drawing.cleared();
  shown(file === undefined ? "undrawn" : "drawing");
  byId("inside").title = file ?? "";
}

/** What the host says of the drawing, where it is still open. */
export function received(message: drawing.ToDrawing): void {
  if (open !== undefined) drawing.received(message);
}

byId("leave").addEventListener("click", leave);
for (const how of ["begin", "choose"] as const) {
  byId(how).addEventListener("click", () => {
    if (told !== undefined) openProcess(how, told);
  });
}
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || open === undefined) return;
  const typing = event.target instanceof HTMLInputElement;
  if (typing || drawing.disarmed()) return;
  event.preventDefault();
  leave();
});
