// The Properties of what is chosen of a Work Process's ports (ports.ts): a
// Subscription, with its end and its filter, or the port that holds it. Each
// change is a gesture on the cluster's design, as one on its canvas is.

import { button, byId, gesture, html } from "./dom.js";
import { filterForm } from "./filterForm.js";
import { find, type Picked, type Port, type Ports, type Side, taking } from "./port.js";
import { field } from "./properties.js";

const panel = byId("view");

function act(label: string, title: string, does: () => void): HTMLButtonElement {
  const made = button(label, does);
  made.className = "act";
  made.title = title;
  return made;
}

/** What is at the other end of `held`, chosen among the parts that may be. */
function endRow(ports: Ports, side: Side, port: Port, held: readonly string[]): HTMLElement {
  const made = html("label", undefined, port.end === undefined ? "property missing" : "property");
  made.dataset["key"] = "end";
  const receives = side === "receives";
  made.title = receives
    ? "The Receive Port or Work Process whose Messages it is drawn from. It limits nothing: the filter does"
    : "The Send Port, Send Port Group or Work Process the Messages go to";
  const select = html("select");
  const offers = ports.offers[side];
  const known = offers.some((end) => end.id === port.end);
  if (!known) select.append(new Option(port.end === undefined ? "Choose…" : port.name, ""));
  select.append(...offers.map((end) => new Option(`${end.name} · ${end.title}`, end.id)));
  select.value = known ? port.end ?? "" : "";
  select.addEventListener("change", () => {
    if (select.value === "") return;
    const { id } = ports.process;
    gesture({ port: { process: id, side, subscriptions: held, end: select.value } });
  });
  made.append(html("span", receives ? "From" : "To"), select);
  return made;
}

function drawPort(ports: Ports, side: Side, port: Port): void {
  const held = port.subscriptions.map((one) => one.id);
  panel.append(
    html("h2", port.name),
    html("p", side === "receives" ? "Port that receives" : "Port that publishes"),
  );
  if (port.open !== undefined) panel.append(html("p", port.open, "undefined"));
  panel.append(endRow(ports, side, port, held), html("h3", "Subscriptions"));
  const list = html("ul");
  list.append(...port.subscriptions.map((one) => html("li", `${one.name}: ${taking(one)}`)));
  const actions = html("div", undefined, "actions");
  const { end } = port;
  if (end !== undefined && ports.offers[side].some((one) => one.id === end)) {
    actions.append(act("Add a Subscription", "Another one with the same end", () => {
      gesture({ port: { process: ports.process.id, side, end } });
    }));
  }
  const many = held.length === 1 ? "its Subscription" : `its ${held.length} Subscriptions`;
  actions.append(act("Delete", `Take the port away with ${many}`, () => {
    gesture({ delete: { ids: held } });
  }));
  panel.append(list, actions);
}

/** The panel for what is `picked`; whether it is still there. */
export function drawPicked(ports: Ports, picked: Picked): boolean {
  const found = find(ports, picked.id);
  if (found === undefined) return false;
  panel.replaceChildren();
  const { side, port, one } = found;
  const unassigned = ports.unassigned.includes(port);
  if (picked.whole && !unassigned) {
    drawPort(ports, side, port);
    return true;
  }
  const name = field("Name", one.name, (value) => {
    if (value.trim() !== "") gesture({ rename: { id: one.id, name: value } });
  });
  panel.append(html("h2", one.name), html("p", "Subscription"));
  for (const open of [port.open, one.open]) {
    if (open !== undefined) panel.append(html("p", open, "undefined"));
  }
  if (unassigned) {
    panel.append(
      html("p", "The design does not say who publishes what it takes.", "hint"),
      act(`${ports.process.name} publishes it`, "Put it in the ports of this Work Process", () => {
        const process = ports.process.id;
        gesture({ port: { process, side, subscriptions: [one.id] } });
      }),
    );
  }
  panel.append(
    name,
    endRow(ports, side, port, [one.id]),
    filterForm(one, ports),
    html("p", "The filter is asked of every Message published in the integration.", "hint"),
  );
  const actions = html("div", undefined, "actions");
  actions.append(act("Delete", "Take the Subscription away from the design", () => {
    gesture({ delete: { ids: [one.id] } });
  }));
  panel.append(actions);
  return true;
}
