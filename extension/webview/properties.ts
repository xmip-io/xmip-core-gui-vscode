// The Work Process designer's properties panel (ADR-0066, amendment
// 2026-10-22): what the chosen step or flow holds, each value changed in
// place, and the problems that keep the design from compiling. Every change
// is an edit xmip-lsp makes. The step declares its editable properties.

import type { Call, Diagram, Shape } from "./diagram.js";
import { button, byId, html, redraw } from "./dom.js";

const properties = byId("view");

/** One row: its label and the text it holds, change told what is typed. */
export function field(label: string, value: string, change: (value: string) => void): HTMLElement {
  const row = html("label", undefined, "property");
  row.dataset["key"] = label;
  const input = html("input");
  input.value = value;
  input.addEventListener("change", () => {
    change(input.value);
  });
  row.append(html("span", label), input);
  return row;
}

function remove(id: string): HTMLElement {
  const made = button("Remove", () => {
    redraw({ edit: "remove", id });
  });
  made.className = "act";
  return made;
}

/** The panel for what is `chosen`, a step or a flow by its identifier, or the process. */
export function drawProperties(diagram: Diagram, chosen: string | undefined): void {
  properties.replaceChildren();
  const shape = diagram.nodes.find((candidate) => candidate.id === chosen);
  const flow = diagram.flows.find((candidate) => candidate.id === chosen);
  if (shape !== undefined) {
    properties.append(
      html("h2", shape.name === "" ? shape.id : shape.name),
      html("p", shape.kind),
      field("Name", shape.name, (name) => {
        redraw({ edit: "rename", id: shape.id, name });
      }),
    );
    shapeProperties(shape);
    properties.append(remove(shape.id));
  } else if (flow !== undefined) {
    properties.append(
      html("h2", flow.id),
      html("p", "Flow"),
      field("Condition", flow.condition ?? "", (condition) => {
        redraw({
          edit: "condition",
          flow: flow.id,
          condition: condition === "" ? null : condition,
        });
      }),
    );
    properties.append(remove(flow.id));
  } else {
    properties.append(
      html("h2", diagram.process === "" ? "No process yet" : diagram.process),
      html("p", "Work Process. Select a step or a flow."),
    );
  }
  for (const problem of diagram.problems) {
    properties.append(html("p", `${problem.at}: ${problem.why}`, "refused"));
  }
}

function shapeProperties(shape: Shape): void {
  const extension = (name: string, value: object | null): void => {
    redraw({ edit: "extension", id: shape.id, name, value });
  };
  if (shape.presentation.properties.includes("call")) {
    const call = shape.call ?? { module: "", unit: "", settings: [] };
    const set = (part: Partial<Call>): void => {
      extension("call", { ...call, ...part });
    };
    properties.append(
      field("Module", call.module, (module) => {
        set({ module });
      }),
      field("Unit", call.unit, (unit) => {
        set({ unit });
      }),
    );
  }
  if (shape.presentation.properties.includes("batch")) {
    const batch = shape.batch ?? { most: "", within: null };
    properties.append(
      field("Batch: most", batch.most, (most) => {
        extension("batch", most === "" ? null : { most, within: batch.within });
      }),
      field("Batch: within", batch.within ?? "", (within) => {
        extension("batch", { most: batch.most, within: within === "" ? null : within });
      }),
    );
  }
  if (shape.presentation.properties.includes("correlation")) {
    properties.append(field("Correlation", shape.correlation ?? "", (correlation) => {
      extension("correlate", correlation === "" ? null : { correlation });
    }));
  }
  if (shape.presentation.properties.includes("duration")) {
    properties.append(field("Duration", shape.timer ?? "", (duration) => {
      redraw({ edit: "timer", id: shape.id, duration });
    }));
  }
}
