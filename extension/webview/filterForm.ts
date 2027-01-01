// A Subscription's filter in the properties: rows and groups, or its text.
// The rows are a working copy until Apply; the server says what they read
// as, and refuses what does not.

import { button, gesture, host, html, tell } from "./dom.js";
import { everything, type Part, part } from "./filter.js";
import { keep, keptValue } from "./kept.js";
import type { Frame, Line } from "./model.js";

/** Rows changed and not applied: of which line, and what its filter was. */
interface Unapplied {
  readonly line: string;
  readonly was: string;
  readonly rows: Part;
}

let serial = 0;
let reading: { readonly ticket: number; accept(rows: Part | string): void } | undefined;

/** What the server read of a filter, for the form that asked. */
export function readFilter(ticket: number | undefined, read: Part | string): void {
  if (reading?.ticket !== ticket) return;
  const accept = reading?.accept;
  reading = undefined;
  accept?.(read);
}

function ask(message: object, accept: (read: Part | string) => void): void {
  serial += 1;
  reading = { ticket: serial, accept };
  host.postMessage({ ...message, ticket: serial });
}

export function filterForm(
  line: Pick<Line, "id" | "filter">,
  frame: Pick<Frame, "operators" | "kinds"> | undefined,
): HTMLElement {
  const form = html("section", undefined, "filter");
  const was = JSON.stringify(line.filter);
  const unapplied = keptValue<Unapplied>("filter");
  const mine = unapplied?.line === line.id && unapplied.was === was;
  let working = structuredClone(mine ? unapplied.rows : line.filter ?? everything());
  const rows = html("div");
  const expression = html("textarea");
  expression.spellcheck = false;
  expression.placeholder = "message.MessageType == \"Order\" && message.Amount > 1000";
  expression.setAttribute("aria-label", "Filter as text");
  const apply = (): void => {
    gesture({ filter: { line: line.id, filter: working } });
  };
  const changed = (): void => {
    keep("filter", { line: line.id, was, rows: working });
  };
  const draw = (): void => {
    rows.replaceChildren(part(working, (value) => {
      working = value ?? everything();
      changed();
      draw();
    }, {
      operators: frame?.operators ?? [],
      kinds: frame?.kinds ?? [],
      structural: () => {
        changed();
        draw();
      },
      typed: changed,
    }));
    if (working.shape === "group" && working.parts.length === 0) {
      rows.append(html("p", "Empty filter: every Message published matches.", "hint"));
    }
    form.replaceChildren(html("h3", "Filter"), rows, applies, asText);
  };
  const applies = button("Apply filter", apply);
  const asText = button("As text", () => {
    ask({ type: "filterText", structure: working }, (read) => {
      if (typeof read !== "string" || !form.isConnected) return;
      expression.value = read;
      form.replaceChildren(html("h3", "Filter"), expression, appliesText, asRows);
      expression.focus();
    });
  });
  const read = (then: () => void): void => {
    ask({ type: "filterStructure", filter: expression.value }, (rows) => {
      if (typeof rows === "string" || !form.isConnected) return;
      tell("");
      working = rows;
      changed();
      then();
    });
  };
  const appliesText = button("Apply filter", () => {
    read(apply);
  });
  const asRows = button("As rows", () => {
    read(draw);
  });
  draw();
  return form;
}
