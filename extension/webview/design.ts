// The design as a page holds it: what the server answered last, and what is
// selected in it. The canvas draws it and the Properties read it, each in a
// page of its own (docked.ts), so nothing here draws.

import { gesture } from "./dom.js";
import type { Point } from "./geometry.js";
import type { Issue } from "./issues.js";
import { keptValue } from "./kept.js";
import type { Drawing, Frame, Line, Part } from "./model.js";

export let drawing: Drawing = {
  issues: [],
  parts: [],
  lines: [],
  frames: [],
  reach: [0, 0, 1, 1],
  toolboxes: [],
  joins: {},
};

/** `next` held as the design. */
export function holds(next: Drawing): void {
  drawing = next;
}

/** The parts, lines and frames selected, by their ids. */
export const selected = new Set<string>(keptValue<string[]>("selected") ?? []);

/** `ids` selected alone. */
export function selects(ids: readonly string[]): void {
  selected.clear();
  for (const id of ids) selected.add(id);
}

export function part(id: string | undefined): Part | undefined {
  return drawing.parts.find((one) => one.id === id);
}
export function line(id: string | undefined): Line | undefined {
  return drawing.lines.find((one) => one.id === id);
}
export function frame(id: string | undefined): Frame | undefined {
  return id === undefined ? undefined : drawing.frames.find((one) => one.id === id);
}

/** Whether it shows what runs where. */
export function onNodes(): boolean {
  return drawing.frames.some((one) => one.node !== undefined);
}

/** What `id` is drawn as: itself, or the part of the design it is. */
export function shownAs(id: string): string | undefined {
  if ((part(id) ?? line(id) ?? frame(id)) !== undefined) return id;
  return drawing.parts.find((one) => one.of === id)?.id;
}

/** What is wrong with a part, line or frame, and what is open in it. */
export function issuesOf(one: { readonly id?: string }): readonly Issue[] {
  const id = (one as Partial<Part>).of ?? one.id;
  return id === undefined ? [] : drawing.issues.filter((issue) => issue.owner === id);
}

/** What the part, line or frame `id` is called. */
export function nameOf(id: string | undefined): string | undefined {
  return (part(id) ?? line(id) ?? frame(id))?.name;
}

/** What is written on a Subscription's line: its filter, shortened. */
export function worded(one: Line, most = 42): string {
  const { filter } = one;
  const words = filter?.shape === "group" && filter.parts.length === 0
    ? "every Message"
    : one.summary ?? one.name;
  return words.length > most ? `${words.slice(0, most - 1)}…` : words;
}

/** The frame of a node at `at`, or of what no node runs. */
export function nodeAt(at: Point): Frame | undefined {
  return drawing.frames.find((one) =>
    one.node !== undefined && at.x >= one.x && at.x <= one.x + one.width
    && at.y >= one.y && at.y <= one.y + one.height
  );
}

/** The kinds a line from the part `id` is taken by. */
export function takesFrom(id: string): readonly string[] {
  return drawing.joins[part(id)?.kind ?? ""] ?? [];
}

// -- What is asked of what is selected ----------------------------------------

/** `parts` run on `node`, or on none where it is empty. */
export function run(parts: readonly Part[], node: string): void {
  gesture({ run: { parts: parts.map((one) => one.id), to: node === "" ? null : node } });
}

/** Take what is selected away: from the design, or, on the nodes, off its node. */
export function remove(): void {
  const parts = drawing.parts.filter((one) => selected.has(one.id));
  if (onNodes() && parts.length > 0) run(parts, "");
  else if (selected.size > 0) gesture({ delete: { ids: [...selected] } });
}

export function copy(): void {
  if (selected.size > 0) gesture({ copy: { ids: [...selected] } });
}
