// Both designers receive typed, externally tagged edits with a blank name.
// Keep the tag and any additional fields supplied by the native component.

import { button, edit, html } from "./dom.js";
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

/** A key the server offers to set on an entry, and what it may take. */
export interface Offered {
  readonly key: string;
  readonly kind: string;
  readonly required: boolean;
  readonly choices: readonly string[];
  readonly meaning?: string;
  /** The keys one element of an array of unnamed tables holds. */
  readonly elements?: readonly Offered[];
}

/**
 * A form adding one element to an array of unnamed tables, such as a
 * Party's identity: one value for each key the server offers, in TOML.
 */
export function drawElement(
  shown: HTMLElement,
  section: readonly string[],
  at: string,
  list: Offered,
): void {
  const row = html("div", undefined, "actions");
  const inputs: { readonly inner: Offered; readonly value: HTMLInputElement }[] = [];
  for (const inner of list.elements ?? []) {
    const value = keptInput(`${at}.${list.key}.${inner.key}`);
    value.placeholder = `${inner.key}${inner.required ? " (required)" : ""}, in TOML`;
    value.title = inner.meaning ?? "";
    if (inner.choices.length > 0) {
      const words = html("datalist");
      words.id = `offered-${list.key}-${inner.key}`;
      for (const word of inner.choices) {
        words.append(new Option(word, `"${word}"`));
      }
      value.setAttribute("list", words.id);
      row.append(words);
    }
    inputs.push({ inner, value });
    row.append(value);
  }
  const add = button(`Add to ${list.key}`, () => {
    const values = inputs
      .filter((input) => input.value.value !== "")
      .map((input) => ({ key: [input.inner.key], value: input.value.value }));
    edit({ "add-element": { section, key: [list.key], values } });
  });
  row.append(add);
  row.dataset["field"] = list.key;
  shown.append(html("h3", `Add to ${list.key}`), row);
}
