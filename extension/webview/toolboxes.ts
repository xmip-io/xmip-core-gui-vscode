// The Toolbox, a view of its own: every tool the canvas in front offers,
// found by its name. One is dragged onto the canvas, or pressed; what a press
// does is the canvas's to say.

import { canvas, carry, front, type Of, type ToToolbox } from "./docked.js";
import { button, byId, host, html, themed } from "./dom.js";
import type { Tool, Toolbox } from "./model.js";
import { holding } from "./wording.js";

const find = byId("find") as HTMLInputElement;
const list = byId("kinds");
/** What is shown, and as it was told. */
let shown: ToToolbox = { type: "nothing" };
let told = "";

/** The tools whose label or hint holds every word of `query`, box by box. */
function found(all: readonly Toolbox[], query: string): readonly Toolbox[] {
  const holds = holding(query);
  return all
    .map((box) => ({
      title: box.title,
      offers: box.offers.filter((one) => holds(`${one.label} ${one.hint} ${box.title}`)),
    }))
    .filter((box) => box.offers.length > 0);
}

function drawTool(tool: Tool, of: Of, armed: boolean): HTMLButtonElement {
  const item = button("", () => {});
  item.className = armed ? "tool armed" : "tool";
  item.setAttribute("aria-pressed", String(armed));
  item.draggable = true;
  item.title = tool.hint;
  const shape = html("i", undefined, `mark ${tool.kind}`);
  shape.setAttribute("aria-hidden", "true");
  item.append(shape, html("span", tool.label));
  item.addEventListener("dragstart", (event) => {
    carry(event, of, tool);
    canvas({ type: "held", tool });
  });
  item.addEventListener("dragend", () => {
    canvas({ type: "held" });
  });
  item.addEventListener("dblclick", () => {
    canvas({ type: "pressed", tool, how: "double" });
  });
  item.addEventListener("click", (event) => {
    // A press of Enter or Space is a click with no button of a mouse.
    canvas({ type: "pressed", tool, how: event.detail === 0 ? "key" : "click" });
  });
  return item;
}

function draw(): void {
  find.hidden = shown.type === "nothing";
  if (shown.type === "nothing") {
    list.replaceChildren(
      html("p", "Open a cluster design or a Work Process, and its tools are here.", "hint"),
    );
    return;
  }
  const { of, armed, boxes } = shown;
  const closed = new Set(
    [...list.querySelectorAll<HTMLDetailsElement>("details")]
      .filter((box) => !box.open).map((box) => box.dataset["title"]),
  );
  const searching = find.value.trim() !== "";
  const some = found(boxes, find.value);
  list.replaceChildren(...some.map((box) => {
    const made = html("details", undefined, "toolbox");
    made.dataset["title"] = box.title;
    made.open = searching || !closed.has(box.title);
    made.append(
      html("summary", box.title),
      ...box.offers.map((tool) => drawTool(tool, of, tool.label === armed)),
    );
    return made;
  }));
  if (some.length === 0) list.append(html("p", "No tool is called that.", "hint"));
}

find.addEventListener("input", draw);

window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.preventDefault();
  if (find.value === "") return front();
  find.value = "";
  draw();
});

window.addEventListener("message", (event: MessageEvent<ToToolbox>) => {
  // The same tools told again leave what is being dragged where it is.
  const now = JSON.stringify(event.data);
  if (now === told) return;
  told = now;
  shown = event.data;
  draw();
});

themed();
draw();
host.postMessage({ type: "ready" });
