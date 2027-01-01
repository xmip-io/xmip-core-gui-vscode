// A Subscription's filter as rows, in the shape of the classic filter
// dialog: rows of property, operator, value and kind, gathered in And and Or
// groups, with Not around any part (ADR-0064). It holds no rule: which
// operators and kinds exist, what a filter's text is and whether a row reads
// are the server's. The rows are the developer's working copy, changed in
// place as they are typed in and sent whole when applied.

import { button, choice, html } from "./dom.js";

interface Condition {
  shape: "condition";
  property: string;
  operator: string;
  value: string;
  kind: string;
}
interface Group {
  shape: "group";
  join: "and" | "or";
  parts: Part[];
}
interface Not {
  shape: "not";
  part: Part;
}
export type Part = Condition | Group | Not;

/** What the rows offer, as the server sends it, and what they tell of a change. */
export interface Editing {
  readonly operators: readonly string[];
  readonly kinds: readonly string[];
  /** A part added, removed or moved: the rows are drawn again. */
  readonly structural: () => void;
  /** A row typed in: the rows stay as they are. */
  readonly typed: () => void;
}

/** What may be replaced, or removed by undefined, in a part's parent. */
type Put = (replaced: Part | undefined) => void;

/** The filter that lets every Message through: an empty And group. */
export function everything(): Group {
  return { shape: "group", join: "and", parts: [] };
}

function condition(editing: Editing): Condition {
  return {
    shape: "condition",
    property: "",
    operator: editing.operators[0] ?? "",
    value: "",
    kind: editing.kinds[0] ?? "",
  };
}

/** One part of the filter, and how to replace or remove it in its parent. */
export function part(shown: Part, put: Put, editing: Editing): HTMLElement {
  switch (shown.shape) {
    case "condition":
      return row(shown, put, editing);
    case "not": {
      const wrapper = html("div", undefined, "not");
      wrapper.append(
        html("span", "Not", "label"),
        button("Unwrap", () => {
          put(shown.part);
        }),
        part(shown.part, (replaced) => {
          if (replaced === undefined) {
            put(undefined);
          } else {
            shown.part = replaced;
            editing.structural();
          }
        }, editing),
      );
      return wrapper;
    }
    case "group":
      return group(shown, put, editing);
    default:
      return shown satisfies never;
  }
}

function row(shown: Condition, put: Put, editing: Editing): HTMLElement {
  const line = html("div", undefined, "row");
  const property = html("input");
  property.placeholder = "message.Amount";
  property.value = shown.property;
  property.addEventListener("input", () => {
    shown.property = property.value;
    editing.typed();
  });
  const value = html("input");
  value.placeholder = "value";
  value.value = shown.value;
  value.addEventListener("input", () => {
    shown.value = value.value;
    editing.typed();
  });
  line.append(
    property,
    choice(editing.operators, shown.operator, (operator) => {
      shown.operator = operator;
      editing.typed();
    }),
    value,
    choice(editing.kinds, shown.kind, (kind) => {
      shown.kind = kind;
      editing.typed();
    }),
    button("Not", () => {
      put({ shape: "not", part: shown });
    }),
    button("×", () => {
      put(undefined);
    }),
  );
  return line;
}

function group(shown: Group, put: Put, editing: Editing): HTMLElement {
  const box = html("fieldset", undefined, "group");
  const legend = html("legend");
  legend.append(
    choice(["and", "or"], shown.join, (join) => {
      shown.join = join === "or" ? "or" : "and";
      editing.typed();
    }),
    button("Not", () => {
      put({ shape: "not", part: shown });
    }),
    button("×", () => {
      put(undefined);
    }),
  );
  box.append(legend);

  for (const [index, child] of shown.parts.entries()) {
    box.append(
      part(child, (replaced) => {
        if (replaced === undefined) {
          shown.parts.splice(index, 1);
        } else {
          shown.parts[index] = replaced;
        }
        editing.structural();
      }, editing),
    );
  }

  box.append(
    button("+ Condition", () => {
      shown.parts.push(condition(editing));
      editing.structural();
    }),
    button("+ Group", () => {
      shown.parts.push(everything());
      editing.structural();
    }),
  );
  return box;
}
