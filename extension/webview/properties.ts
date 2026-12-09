// The Work Process designer's properties panel (ADR-0066, amendment
// 2026-10-22): what the chosen step or flow holds, each value changed in
// place, and the problems that keep the design from compiling. Every change
// is an edit xmip-lsp makes; which properties a kind takes is read by its name
// (open problem 461).

import type { Call, Diagram, Shape } from "./diagram.js";
import { button, byId, edit, html } from "./dom.js";

const properties = byId("properties");

function field(label: string, value: string, change: (value: string) => void): HTMLElement {
  const row = html("label", label);
  const input = html("input");
  input.value = value;
  input.addEventListener("change", () => {
    change(input.value);
  });
  row.append(input);
  return row;
}

/** The panel for what is `chosen`, a step or a flow by its identifier, or the process. */
export function drawProperties(diagram: Diagram, chosen: string | undefined): void {
  properties.replaceChildren();
  const shape = diagram.nodes.find((candidate) => candidate.id === chosen);
  const flow = diagram.flows.find((candidate) => candidate.id === chosen);
  if (shape !== undefined) {
    properties.append(
      html("h2", shape.id),
      field("Name", shape.name, (name) => {
        edit({ edit: "rename", id: shape.id, name });
      }),
    );
    shapeProperties(shape);
    properties.append(button("Remove", () => {
      edit({ edit: "remove", id: shape.id });
    }));
  } else if (flow !== undefined) {
    properties.append(
      html("h2", flow.id),
      field("Condition", flow.condition ?? "", (condition) => {
        edit({ edit: "condition", flow: flow.id, condition: condition === "" ? null : condition });
      }),
    );
    properties.append(button("Remove", () => {
      edit({ edit: "remove", id: flow.id });
    }));
  } else {
    properties.append(html("h2", diagram.process === "" ? "No process yet" : diagram.process));
  }
  for (const problem of diagram.problems) {
    properties.append(html("p", `${problem.at}: ${problem.why}`, "refused"));
  }
}

function shapeProperties(shape: Shape): void {
  const extension = (name: string, value: object | null): void => {
    edit({ edit: "extension", id: shape.id, name, value });
  };
  if (shape.kind === "serviceTask") {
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
  if (shape.kind === "receiveTask") {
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
  if (["startEvent", "receiveTask", "messageCatch"].includes(shape.kind)) {
    properties.append(field("Correlation", shape.correlation ?? "", (correlation) => {
      extension("correlate", correlation === "" ? null : { correlation });
    }));
  }
  if (shape.kind === "timerCatch" || shape.kind === "timerBoundary") {
    properties.append(field("Duration", shape.timer ?? "", (duration) => {
      edit({ edit: "timer", id: shape.id, duration });
    }));
  }
}
