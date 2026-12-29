// A name typed over in place: an input over the box or the frame that
// carries the name, the old one selected. Enter or leaving it gives the
// name; Escape leaves the old one.

import { nodes } from "./board.js";
import { frame, part } from "./design.js";
import { byId, gesture, html } from "./dom.js";

let open: HTMLInputElement | undefined;

/** The name of the part or frame `id` typed over. */
export function rename(id: string): void {
  const name = part(id)?.name ?? frame(id)?.name;
  const node = nodes.get(id);
  if (name === undefined || node === undefined) return;
  stopNaming();
  const input = html("input", undefined, "naming");
  open = input;
  input.value = name;
  input.spellcheck = false;
  input.setAttribute("aria-label", `Name of ${name}`);
  const over = byId("board");
  const outer = over.getBoundingClientRect();
  const box = node.getBoundingClientRect();
  const width = Math.max(box.width, 140);
  input.style.left = `${box.left + (box.width - width) / 2 - outer.left}px`;
  input.style.top = `${box.top + box.height / 2 - 14 - outer.top}px`;
  input.style.width = `${width}px`;
  // Taking the input away leaves it, which would give the name again.
  const close = (): boolean => {
    if (open !== input) return false;
    open = undefined;
    input.remove();
    return true;
  };
  const give = (): void => {
    const given = input.value.trim();
    if (close() && given !== "" && given !== name) gesture({ rename: { id, name: given } });
  };
  input.addEventListener("keydown", (event) => {
    // The keys of the canvas are letters here, and Undo is the input's own.
    event.stopPropagation();
    if (event.key === "Enter") give();
    if (event.key === "Escape") close();
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      nodes.get(id)?.focus();
    }
  });
  input.addEventListener("blur", give);
  over.append(input);
  input.focus();
  input.select();
}

/** The name being typed given up: the page is drawn again beneath it. */
export function stopNaming(): void {
  const input = open;
  open = undefined;
  input?.remove();
}
