// Finding on the canvas: what is typed lights every part, Subscription and
// integration it names and dims the rest, counted; Enter goes to the next
// one, selected and near enough to read, Shift+Enter to the one before, and
// Escape leaves what is found selected.

import { choose } from "./acts.js";
import * as board from "./board.js";
import * as design from "./design.js";
import { byId } from "./dom.js";
import { keep, keptText } from "./kept.js";
import { type Named, sought } from "./wording.js";

const field = byId("seek") as HTMLInputElement;
const said = byId("sought");
field.value = keptText("seek") ?? "";

/** The ids found, the best named first. */
let found: readonly string[] = [];
/** Which of them was gone to. */
let at: number | undefined;

/** Everything on the canvas that has a name, and what else is said of it. */
function named(): readonly Named[] {
  const { parts, lines, frames } = design.drawing;
  return [
    ...parts.map(({ id, name, title, transport }) => ({
      id,
      name,
      more: `${title} ${transport ?? ""}`,
    })),
    ...frames.flatMap(({ id, name, kind }) => id === undefined ? [] : [{ id, name, more: kind }]),
    ...lines.filter((one) => one.relation === "subscription")
      .map(({ id, name, summary }) => ({ id, name, more: `Subscription ${summary ?? ""}` })),
  ];
}

function tellCount(): void {
  const many = found.length;
  if (field.value.trim() === "") said.textContent = "";
  else if (many === 0) said.textContent = "Nothing is called that";
  else said.textContent = at === undefined ? `${many} found` : `${at + 1} of ${many}`;
}

/** What is typed looked for again, in the drawing as it is now. */
export function seeking(): void {
  const was = at === undefined ? undefined : found[at];
  found = sought(named(), field.value);
  const again = was === undefined ? -1 : found.indexOf(was);
  at = again < 0 ? undefined : again;
  board.seek(field.value.trim() === "" ? undefined : found);
  tellCount();
}

function go(by: 1 | -1): void {
  const many = found.length;
  if (many === 0) return;
  at = at === undefined ? (by === 1 ? 0 : many - 1) : (at + by + many) % many;
  const id = found[at];
  if (id === undefined) return;
  choose([id]);
  board.look(id);
  tellCount();
}

function left(): void {
  const id = at === undefined ? undefined : found[at];
  field.value = "";
  keep("seek", undefined);
  at = undefined;
  seeking();
  if (id === undefined) byId("viewport").focus({ preventScroll: true });
  else board.focus(id);
}

field.addEventListener("input", () => {
  keep("seek", field.value === "" ? undefined : field.value);
  at = undefined;
  seeking();
});
field.addEventListener("keydown", (event) => {
  if (event.key === "Enter") go(event.shiftKey ? -1 : 1);
  else if (event.key === "Escape") left();
  else return;
  event.preventDefault();
  event.stopPropagation();
});
window.addEventListener("keydown", (event) => {
  const command = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
  if (!command || event.key.toLowerCase() !== "f") return;
  if (document.body.classList.contains("inside")) return;
  event.preventDefault();
  field.focus();
  field.select();
});
