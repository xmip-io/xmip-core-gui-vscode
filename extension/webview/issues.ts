// What stands between the design and its publication, and what is still open
// in it, as the server says each: listed beneath the canvas, and counted on
// the button that publishes the design once nothing stands in its way.

import { button, byId, html } from "./dom.js";
import type { Section } from "./model.js";

export interface Issue {
  readonly said: string;
  /** The nodes that have it; none where it is the whole file's. */
  readonly nodes: readonly string[];
  /** Whether it keeps the design from being published. */
  readonly error: boolean;
  /** The part, line or frame it is of. */
  readonly owner?: string;
  /** What a person calls it. */
  readonly called?: string;
  /** The table and the key it is put right in. */
  readonly section: Section;
  readonly key: readonly string[];
  /** The line of the text it is on. */
  readonly line: number;
}

/** What is said of one, as its line in the list. */
function worded(one: Issue): string {
  const name = one.called;
  const of = name === undefined || one.said.includes(`'${name}'`) ? "" : `${name}: `;
  const where = one.nodes.length === 0 ? "" : ` (${one.nodes.join(", ")})`;
  return `${of}${one.said}${where}`;
}

/** Draw `list`, each leading where `lead` takes it. */
export function problems(list: readonly Issue[], lead: (one: Issue) => void): void {
  const issues = byId("issues");
  issues.replaceChildren();
  const left = list.filter((one) => one.error).length;
  const publish = byId("publish");
  publish.textContent = left === 0 ? "Publish" : counted(left, "problem");
  publish.title = left === 0
    ? "Sign the design and give every node its own"
    : "Go to the first problem. The design is published once none is left";
  publish.classList.toggle("left", left > 0);
  if (list.length === 0) return;
  issues.append(html("strong", `${counted(left, "problem")} · ${list.length - left} open`));
  for (const one of list) {
    const link = button(worded(one), () => {
      lead(one);
    });
    link.className = one.error ? "error" : "open";
    link.title = one.error
      ? "Keeps the design from being published. Press to put it right"
      : "Still open; keeps nothing from being published. Press to give it";
    issues.append(link);
  }
}

function counted(many: number, what: string): string {
  return `${many} ${what}${many === 1 ? "" : "s"}`;
}
