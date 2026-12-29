// A Work Process's ports as xmip-lsp answers them, read by the areas beside
// the drawing (ports.ts) and by the Properties (portForm.ts), each in a page
// of its own. Nothing here draws.

import type { Part as Filter } from "./filter.js";
import type { Section } from "./model.js";

export type Side = "receives" | "publishes";
export const sides: readonly Side[] = ["receives", "publishes"];

/** A part at the other end of a port. */
interface End {
  readonly id: string;
  readonly name: string;
  readonly title: string;
}
export interface Subscription {
  readonly id: string;
  readonly name: string;
  readonly section: Section;
  readonly filter?: Filter;
  readonly summary?: string;
  /** What is still open in it. */
  readonly open?: string;
}
export interface Port {
  readonly name: string;
  readonly title: string;
  /** The part at its other end; none while none is chosen. */
  readonly end?: string;
  readonly open?: string;
  readonly subscriptions: readonly Subscription[];
}
export interface Ports {
  readonly process: End;
  /** Every Work Process the drawing is of, where they are more than one. */
  readonly drawn: readonly End[];
  readonly receives: readonly Port[];
  readonly publishes: readonly Port[];
  /** The Subscriptions no part is said to publish to. */
  readonly unassigned: readonly Port[];
  readonly offers: Readonly<Record<Side, readonly End[]>>;
  readonly operators: readonly string[] | null;
  readonly kinds: readonly string[] | null;
}

/** What is chosen of the ports: a Subscription, or the port that holds it. */
export interface Picked {
  readonly id: string;
  readonly whole: boolean;
}

/** Where `id` stands: its side, its port and itself. */
export function find(
  ports: Ports,
  id: string,
): { readonly side: Side; readonly port: Port; readonly one: Subscription } | undefined {
  const every = [
    ...ports.receives.map((port) => ({ side: "receives", port }) as const),
    ...[...ports.publishes, ...ports.unassigned].map((port) =>
      ({ side: "publishes", port }) as const
    ),
  ];
  for (const { side, port } of every) {
    const one = port.subscriptions.find((held) => held.id === id);
    if (one !== undefined) return { side, port, one };
  }
  return undefined;
}

/** What a Subscription takes, in words. */
export function taking({ filter, summary }: Subscription): string {
  if (filter?.shape === "group" && filter.parts.length === 0) return "every Message";
  return summary ?? "no filter yet";
}
