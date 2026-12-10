// What the Work Process designer draws (ADR-0066, amendment 2026-10-22): a
// design's steps and flows as xmip-lsp answers them, and how a step's kind is
// drawn: round, as a diamond or as a box with a glyph. The kinds and what each
// means are the server's; the drawing reads them by name (open problem 659).

export interface Call {
  readonly module: string;
  readonly unit: string;
  readonly settings: readonly (readonly [string, string])[];
}
export interface Batch {
  readonly most: string;
  readonly within: string | null;
}
export interface Shape {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly parent: string | null;
  readonly attached: string | null;
  readonly call: Call | null;
  readonly debatch: Call | null;
  readonly batch: Batch | null;
  readonly correlation: string | null;
  readonly timer: string | null;
  readonly error: string | null;
}
export interface Flow {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly condition: string | null;
  readonly default: boolean;
  readonly waypoints: readonly Point[];
}
export interface Diagram {
  readonly process: string;
  readonly nodes: readonly Shape[];
  readonly flows: readonly Flow[];
  readonly problems: readonly { readonly at: string; readonly why: string }[];
  /** Each kind the palette offers, and its words. */
  readonly kinds: readonly (readonly [string, string])[];
  readonly width: number;
  readonly height: number;
}
export type Point = readonly [number, number];

const boundaries: readonly string[] = ["errorBoundary", "timerBoundary"];
const events: readonly string[] = [
  "startEvent",
  "endEvent",
  "timerCatch",
  "messageCatch",
  "intermediateThrowEvent",
];
const glyphs: Readonly<Record<string, string>> = {
  serviceTask: "⚙",
  sendTask: "✉",
  receiveTask: "☐",
  task: "",
};

/** Whether a step of `kind` is attached to a task or subprocess: a boundary event. */
export function boundary(kind: string): boolean {
  return boundaries.includes(kind);
}

/** A subprocess first, so what stands in it is drawn over it. */
export function depth(shape: Shape): number {
  return shape.kind === "subProcess" ? 0 : 1;
}

/** Whether the shape is drawn round: an event's. */
export function round(shape: Shape): boolean {
  return events.includes(shape.kind) || boundary(shape.kind);
}

/** Whether the shape is drawn as a diamond: a gateway's. */
export function diamond(shape: Shape): boolean {
  return shape.kind.endsWith("Gateway");
}

/** Whether the caption stands inside the shape: a task's, not an event's. */
export function inside(shape: Shape): boolean {
  return !round(shape) && !diamond(shape);
}

/** The glyph a task of `kind` is marked with, or none. */
export function glyph(kind: string): string {
  return glyphs[kind] ?? "";
}

/** A flow its design draws no waypoints for: from center to center. */
export function straight(flow: Flow, diagram: Diagram): readonly Point[] {
  const center = (id: string): Point => {
    const shape = diagram.nodes.find((candidate) => candidate.id === id);
    return shape === undefined ? [0, 0] : [shape.x + shape.width / 2, shape.y + shape.height / 2];
  };
  return [center(flow.source), center(flow.target)];
}
