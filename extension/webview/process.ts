// The page of the Work Process designer: one .bpmn design in its own
// editor. What is drawn and what is done to it are drawing.ts's.

import { docks, properties, type ToCanvas, type ToProperties } from "./docked.js";
import { byId, host, revised, tell, themed } from "./dom.js";
import { pressed, received, type ToDrawing, zoomBy } from "./drawing.js";

type ToView =
  | ToDrawing
  | ToCanvas
  | Extract<ToProperties, { readonly type: "filterText" | "filterStructure" | "refused" }>;

window.addEventListener("message", (event: MessageEvent<ToView>) => {
  const message = event.data;
  if (message.type === "refused") {
    tell(`REFUSED: ${message.reason}`, true);
    properties(message, "once");
    return;
  }
  // What was asked for in the Properties is answered there.
  if (message.type === "filterText" || message.type === "filterStructure") {
    properties(message, "once");
    return;
  }
  if (message.type === "ports") revised(message.version, false);
  if (message.type === "pressed") return pressed(message.tool, message.how);
  // A step has no lines to choose and is opened nowhere, and nothing is lit for a tool.
  if (message.type === "held" || message.type === "chose" || message.type === "entered") return;
  if (message.type === "diagram") {
    byId("inside").textContent = `Xmip Work Process ${message.answer.process}`;
  }
  received(message);
});

themed();
docks();
for (const [id, factor] of [["zoom-out", 1 / 1.1], ["zoom-in", 1.1], ["fit", undefined]] as const) {
  byId(id).addEventListener("click", () => {
    zoomBy(factor);
  });
}
host.postMessage({ type: "ready" });
