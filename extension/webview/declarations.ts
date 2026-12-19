// Both designers receive typed, externally tagged edits with a blank name.
// Keep the tag and any additional fields supplied by the native component.

import { button, html } from "./dom.js";
import { forgetInput, keptInput } from "./kept.js";

type Template = Readonly<Record<string, { readonly name: string }>>;
export type Declarations = readonly (readonly [string, Template])[];

/** Render the named edits the current view offers, in declaration order. */
export function declare(
  parent: HTMLElement,
  choices: Declarations | undefined,
  key: string,
  apply: (edit: object) => void,
): void {
  const first = choices?.[0];
  if (choices === undefined || first === undefined) {
    return;
  }
  const options = html("select");
  for (const [label] of choices) {
    options.append(new Option(label));
  }
  if (choices.length === 1) {
    parent.append(html("h3", first[0]));
  } else {
    options.setAttribute("aria-label", "Declare");
    parent.append(html("span", "Declare", "label"), options);
  }
  const name = keptInput(key);
  name.placeholder = "name";
  name.setAttribute("aria-label", "Name");
  parent.append(
    name,
    button("Add", () => {
      const selected = choices[options.selectedIndex] ?? first;
      const entry = Object.entries(selected[1])[0];
      if (entry === undefined) {
        return;
      }
      const [tag, fields] = entry;
      apply({ [tag]: { ...fields, name: name.value } });
      name.value = "";
      forgetInput(key);
    }),
  );
}
