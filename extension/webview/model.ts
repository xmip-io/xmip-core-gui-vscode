// What xmip-lsp answers the canvas: the parts, lines and frames as they
// stand, the toolboxes beside them, and the views of the file their
// properties are read from. Every shape is the server's; none is made here.

import type { Offered } from "./declarations.js";
import type { Part as Filter } from "./filter.js";
import type { Issue } from "./issues.js";
import type { Identity } from "./party.js";
import type { Reference } from "./verification.js";

export type Section = readonly string[];

/** The two ways the canvas shows the one file: its design, or what runs where. */
export type Shown = "design" | "nodes";

/** A setting a part's transport declares and the part does not write. */
export interface Setting {
  readonly section: Section;
  readonly key: readonly string[];
  readonly kind: string;
  readonly required: boolean;
  readonly default?: unknown;
  readonly meaning: string;
  readonly choices: readonly string[];
}

export interface Part {
  readonly id: string;
  /** The part of the design it is, where that is drawn more than once or on a node. */
  readonly of?: string;
  readonly kind: string;
  readonly title: string;
  readonly name: string;
  readonly integration: string | null;
  readonly sections: readonly Section[];
  readonly transport?: string;
  readonly settings: readonly Setting[];
  /** Whether it needs an address and has none. */
  readonly unaddressed: boolean;

  readonly large: boolean;
  /** The file a Work Process is drawn in, from the design's folder, where one is named. */
  readonly drawing?: string;
  readonly outside: boolean;
  readonly x: number;
  readonly y: number;
}

export interface Line {
  readonly id: string;
  readonly relation: "flow" | "subscription" | "uses";
  readonly from: string;
  readonly to: string;
  readonly name: string;
  readonly section?: Section;
  readonly filter?: Filter;
  readonly summary?: string;
  /** Whether its ends may be led elsewhere. */
  readonly led: boolean;
  readonly path: string;
  readonly x: number;
  readonly y: number;
}

export interface Frame {
  readonly id?: string;
  readonly name: string;
  readonly kind: string;
  readonly section?: Section;
  /** The node what stands within runs on, empty for none; none for a design's frame. */
  readonly node?: string;
  readonly operators: readonly string[] | null;
  readonly kinds: readonly string[] | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Tool {
  readonly label: string;
  readonly kind: string;
  readonly hint: string;
  /** What the tool is, given back to the server as it came. */
  readonly tool: unknown;
  /** The kinds of part that take it. */
  readonly takes: readonly string[];
}

export interface Toolbox {
  readonly title: string;
  readonly offers: readonly Tool[];
}

export interface Drawing {
  readonly issues: readonly Issue[];
  readonly parts: readonly Part[];
  readonly lines: readonly Line[];
  readonly frames: readonly Frame[];
  /** The left, top, width and height of everything drawn. */
  readonly reach: readonly [number, number, number, number];
  readonly toolboxes: readonly Toolbox[];
  /** Each kind, and the kinds a line from it is taken by. */
  readonly joins: Readonly<Record<string, readonly string[]>>;
}

export interface Field {
  readonly key: readonly string[];
  readonly value: string;
  /** The text the value holds, without its quotes, where it is text. */
  readonly plain?: string;
  readonly kind: string;
  readonly meaning?: string;
}

export interface Entry {
  readonly section: Section;
  readonly name: string;
  readonly fields: readonly Field[];
  readonly offered?: readonly Offered[];
  readonly identities?: readonly Identity[];
}

export interface View {
  readonly kind: string;
  readonly title: string;
  readonly note?: string;
  readonly starts_section?: boolean;
  readonly entries: readonly Entry[];
}

/** A name the file may hold, with the names it may be. */
export interface Named extends Reference {
  readonly choices?: readonly string[];
}

export interface Views {
  readonly cluster: string;
  /** The cluster as every surface shows it, and its tooltip: the runtime's. */
  readonly named: { readonly shown: string; readonly title: string };
  readonly views: readonly View[];
  readonly references?: readonly Named[];
  readonly canvas: Drawing;
}

/** Whether two paths name the same table. */
export function same(one: Section, other: Section): boolean {
  return one.length === other.length && one.every((step, at) => step === other[at]);
}

/** The entry at `section`, in whichever view holds it. */
export function entryAt(views: Views, section: Section): Entry | undefined {
  for (const view of views.views) {
    const found = view.entries.find((entry) => same(entry.section, section));
    if (found !== undefined) return found;
  }
  return undefined;
}
