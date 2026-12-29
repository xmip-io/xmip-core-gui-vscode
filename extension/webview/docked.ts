// What the canvas, the Toolbox and the Properties say to one another. Each
// is a page of its own, so that the developer hides, shows and places the
// two as VS Code's own views (ADR-0064, amendment 2026-12-29). The extension
// host carries every message (src/docked.ts); the canvas is the one that
// knows, and the two show what it tells them.

import type { Diagram } from "./diagram.js";
import { host } from "./dom.js";
import type { Part } from "./filter.js";
import type { Section, Tool, Toolbox, Views } from "./model.js";
import type { Picked, Ports } from "./port.js";
import type { Result } from "./verification.js";

/** What the tools are of: the cluster's design, or a Work Process's drawing. */
export type Of = "design" | "process";

/** What the Toolbox is told. */
export type ToToolbox =
  | {
    readonly type: "toolbox";
    readonly of: Of;
    readonly boxes: readonly Toolbox[];
    /** The label of the tool the next click on the canvas uses. */
    readonly armed?: string | undefined;
  }
  | { readonly type: "nothing" };

/** What the Properties are told. */
export type ToProperties =
  | {
    readonly type: "design";
    readonly views: Views;
    readonly version: number;
  }
  | { readonly type: "chosen"; readonly selected: readonly string[]; readonly setting?: Section }
  | {
    readonly type: "diagram";
    readonly answer: Diagram;
    readonly chosen?: string | undefined;
    /** What is chosen of its ports, at the revision of the design they are in. */
    readonly ports?: Ports;
    readonly picked?: Picked;
    readonly version?: number;
  }
  | { readonly type: "nothing"; readonly said?: string }
  | { readonly type: "reach"; readonly section?: Section; readonly key?: readonly string[] }
  | { readonly type: "refused"; readonly reason: string }
  | { readonly type: "invalidate" }
  | { readonly type: "filterText"; readonly answer: { readonly text: string }; ticket?: number }
  | { readonly type: "filterStructure"; readonly answer: Part; ticket?: number }
  | Result;

/** What the canvas is asked by the two. */
export type ToCanvas =
  | { readonly type: "held"; readonly tool?: Tool }
  | { readonly type: "pressed"; readonly tool: Tool; readonly how: "click" | "double" | "key" }
  | { readonly type: "chose"; readonly ids: readonly string[] }
  | { readonly type: "entered"; readonly id: string };

/**
 * How a message is carried. The host keeps what is told `anew`, in place of
 * all it kept, and `more` beside it, for a view shown later; what is told
 * `once` it does not keep.
 */
type Kept = "anew" | "more" | "once";

/** The Toolbox told what it holds. */
export function toolbox(message: ToToolbox): void {
  host.postMessage({ type: "docked", side: "toolbox", kept: "anew", message });
}

/** The Properties told what they show; with `show`, they are brought out too. */
export function properties(message: ToProperties, kept: Kept, show = false): void {
  host.postMessage({ type: "docked", side: "properties", kept, show, message });
}

/** The Properties brought out, the keyboard in the field of `key`, or in the first. */
export function reach(section?: Section, key?: readonly string[]): void {
  const where = section === undefined || key === undefined ? {} : { section, key };
  properties({ type: "reach", ...where }, "once", true);
}

/** The canvas asked something by a docked page. */
export function canvas(message: ToCanvas): void {
  host.postMessage({ type: "canvas", message });
}

/** The keyboard given to the canvas. */
export function front(): void {
  host.postMessage({ type: "front" });
}

// -- A tool dragged from one page to another ----------------------------------

/** The kind of data a tool is dragged as: only the canvas it is for takes it. */
const carriedAs: Readonly<Record<Of, string>> = {
  design: "application/x-xmip-design",
  process: "application/x-xmip-process",
};

export function carry(event: DragEvent, of: Of, tool: Tool): void {
  const carrier = event.dataTransfer;
  if (carrier === null) return;
  carrier.setData(carriedAs[of], JSON.stringify(tool));
  carrier.effectAllowed = "copy";
}

/** Whether what is dragged is a tool `of` this canvas: what it is, is told once let go. */
export function carries(event: DragEvent, of: Of): boolean {
  return event.dataTransfer?.types.includes(carriedAs[of]) === true;
}

/** The tool let go. */
export function carried(event: DragEvent, of: Of): Tool | undefined {
  const said = event.dataTransfer?.getData(carriedAs[of]) ?? "";
  return said === "" ? undefined : JSON.parse(said) as Tool;
}

/** The buttons of the bar that show or hide the two. */
export function docks(): void {
  for (const side of ["toolbox", "properties"] as const) {
    document.getElementById(`toggle-${side}`)?.addEventListener("click", () => {
      host.postMessage({ type: "toggle", side });
    });
  }
}
