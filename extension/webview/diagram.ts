// The BPMN component supplies each step's figure, glyph and editable properties.
// The webview renders those instructions without classifying BPMN element names.

export interface Call {
  readonly module: string;
  readonly unit: string;
  readonly settings: readonly (readonly [string, string])[];
}
export interface Batch {
  readonly most: string;
  readonly within: string | null;
}
interface Presentation {
  readonly figure: "circle" | "terminal" | "boundary" | "box" | "frame" | "diamond";
  readonly glyph: string;
  readonly properties: readonly ("call" | "batch" | "correlation" | "duration")[];
}
export interface Shape {
  readonly presentation: Presentation;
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
  readonly boundaries: readonly string[];
  readonly nodes: readonly Shape[];
  readonly flows: readonly Flow[];
  readonly problems: readonly { readonly at: string; readonly why: string }[];
  /** Each kind the palette offers, and its words. */
  readonly kinds: readonly (readonly [string, string])[];
  readonly width: number;
  readonly height: number;
}
export type Point = readonly [number, number];

/** A subprocess first, so what stands in it is drawn over it. */
export function depth(shape: Shape): number {
  return shape.presentation.figure === "frame" ? 0 : 1;
}

/** Whether the shape is drawn round: an event's. */
export function round(shape: Shape): boolean {
  const { figure } = shape.presentation;
  return figure === "circle" || figure === "terminal" || figure === "boundary";
}

/** Whether the shape is drawn as a diamond: a gateway's. */
export function diamond(shape: Shape): boolean {
  return shape.presentation.figure === "diamond";
}

/** Whether the caption stands inside the shape: a task's, not an event's. */
export function inside(shape: Shape): boolean {
  return !round(shape) && !diamond(shape);
}

/** A flow its design draws no waypoints for: from center to center. */
export function straight(flow: Flow, diagram: Diagram): readonly Point[] {
  const center = (id: string): Point => {
    const shape = diagram.nodes.find((candidate) => candidate.id === id);
    return shape === undefined ? [0, 0] : [shape.x + shape.width / 2, shape.y + shape.height / 2];
  };
  return [center(flow.source), center(flow.target)];
}
