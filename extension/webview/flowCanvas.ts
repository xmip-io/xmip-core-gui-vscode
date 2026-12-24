import type { Target } from "./context.js";
import type { Entry, View } from "./designer.js";
import { button, html } from "./dom.js";
import { type Flow, integrationFlow, type Selection, type Step } from "./flow.js";
import { type Bind, flowEditor } from "./flowEdit.js";
import { keep, keptValue } from "./kept.js";
import { portTools } from "./ports.js";
import { createdSubscription, subscriptionTools } from "./subscription.js";
import type { Reference } from "./verification.js";

interface Actions {
  open(view: View, entry: Entry): void;
  properties(view: View, entry: Entry, panel: HTMLElement): void;
  tools(create: (view: View, target?: Target) => boolean): void;
  drops: Map<HTMLElement, Target>;
}

function picker(
  parent: HTMLElement,
  title: string,
  items: readonly string[],
  selected: number,
  change: (index: number) => void,
): void {
  const label = html("label", title);
  const select = html("select");
  for (const word of items) select.append(new Option(word));
  select.selectedIndex = selected;
  select.addEventListener("change", () => change(select.selectedIndex));
  label.append(select);
  parent.append(label);
}

function card(
  title: string,
  name: string,
  actions: Actions,
  target?: Target,
  movable = false,
): HTMLElement {
  const item = target || movable ? html("button") : html("div");
  item.className = "flow-card";
  if (target) {
    item.addEventListener("click", () => actions.open(target.view, target.entry));
    item.title = "Inspect " + target.entry.name;
    if (target.view.kind !== "route") actions.drops.set(item, target);
  }
  item.append(html("small", title), html("strong", name));
  return item;
}

function step(flow: Flow, node: Step, actions: Actions): HTMLElement {
  const target = flow.target(node);
  const item = card(node.title, node.name, actions, target);
  if (target) {
    for (const ref of flow.uses(target.entry)) {
      if (ref.key[0] === "receive_port") continue;
      item.append(html("span", (ref.names ?? ref.key.join(".")) + " · " + ref.name));
    }
  }
  return item;
}

function wire(text: string): HTMLElement {
  return html("div", text, "flow-wire");
}

function delivery(
  parent: HTMLElement,
  flow: Flow,
  end: Step,
  actions: Actions,
  bind: Bind,
  location: (port: Entry, name: string) => void,
): void {
  const grouped = end.kind === "send-port-group";
  if (grouped) parent.append(step(flow, end, actions), wire("Group members"));
  const ports = grouped ? flow.members(end) : [end];
  if (!ports.length) parent.append(html("p", "No resolved group members.", "hint"));
  const branches = html("div", undefined, "flow-branches");
  for (const port of ports) {
    const branch = html("div", undefined, "flow-branch");
    branch.append(step(flow, port, actions), wire("Stream · delivery order"));
    const entry = flow.target(port)?.entry;
    const order = entry?.delivery_order ?? [];
    if (order.length > 1) {
      branch.append(html("small", "Drag or select two Locations to change priority.", "hint"));
    }
    if (!order.length) branch.append(html("small", "Send Location · Verified later"));
    for (const [index, name] of order.entries()) {
      const movable = order.length > 1;
      const item = card("Send Location · " + (index + 1), name, actions, undefined, movable);
      if (entry && movable) bind(item, { kind: "location", port: entry, index });
      branch.append(item);
      if (entry) {
        const change = button("Edit Location", () => location(entry, name));
        change.title = "Edit " + name;
        branch.append(change);
      }
    }
    branches.append(branch);
  }
  parent.append(branches);
}

export function flowCanvas(
  board: HTMLElement,
  inspector: HTMLElement,
  owners: Entry[],
  views: readonly View[],
  references: readonly Reference[],
  preferred: Entry | undefined,
  original: Actions,
): void {
  const last = keptValue<Selection>("flow");
  const owner = owners.find((item) => item.section.every((p, i) => preferred?.section[i] === p))
    ?? owners.find((item) => item.name === last?.owner) ?? owners[0]!;
  const update = (selection: Selection) => {
    keep("flow", selection);
    flowCanvas(board, inspector, owners, views, references, undefined, original);
  };

  const path = html("section", undefined, "flow-path");
  path.setAttribute("aria-label", "Integration flow");
  original.drops.clear();
  board.replaceChildren(path);
  board.scrollTop = 0;
  inspector.replaceChildren(html("h2", "Trace a Message"));
  const controls = html("div", undefined, "flow-controls");
  inspector.append(controls);
  picker(controls, "Integration", owners.map((item) => item.name), owners.indexOf(owner), (i) => {
    keep("port", undefined);
    update({ owner: owners[i]!.name, source: "", branches: [] });
  });
  path.append(html("h2", owner.name));
  const ports = portTools(path, owner, views, original.properties);
  original.tools(ports.create);
  const actions: Actions = {
    ...original,
    open(view, entry) {
      if (view.kind.endsWith("-port") || view.kind === "receive-location") {
        ports.inspect({ view, entry });
      } else original.open(view, entry);
    },
  };
  if (!owner.routes) {
    keep("flow", { owner: owner.name, source: "", branches: [] });
    path.append(html("p", owner.problems?.join(" · ") || "Complete the design to trace routes."));
    return;
  }
  const flow = integrationFlow(owner, views, references);
  const saved = last?.owner === owner.name ? last : undefined;
  const source = flow.sources.find((s) =>
    preferred && (
      flow.target(s)?.entry === preferred || flow.receivePort(s)?.link?.entry === preferred
    )
  )
    ?? flow.sources.find((s) => s.id === saved?.source) ?? flow.sources[0];
  const options = source ? flow.offered(source) : [];
  const matches = (node: Step) => {
    const end = flow.destination(node);
    return end && preferred && (flow.target(end)?.entry === preferred
      || flow.members(end).some((member) => flow.target(member)?.entry === preferred));
  };
  const added = createdSubscription(owner.routes);
  const first = added ?? options.find(matches)
    ?? options.find((s) => flow.destination(s)?.kind === "send-port")
    ?? options[0];
  const ids = !added && saved?.source === source?.id && saved && !options.some(matches)
    ? saved.branches
    : first
    ? [first.id]
    : [];
  const hops = source ? flow.trace(source, ids) : [];
  const branches = hops.map(({ branch }) => branch.id);
  const unmatched = ids[hops.length] === ""
    && (!hops.length || hops.at(-1)?.end?.kind === "work-process");
  if (unmatched) branches.push("");
  keep("flow", { owner: owner.name, source: source?.id ?? "", branches });
  const open = subscriptionTools(path, owner.routes!, flow);
  if (!source) {
    path.append(html("p", "No Receive Location is defined in this integration."));
    return;
  }
  picker(
    controls,
    "Receive Location",
    flow.sources.map((s) => s.name),
    flow.sources.indexOf(source),
    (i) => update({ owner: owner.name, source: flow.sources[i]!.id, branches: [] }),
  );
  const bind = flowEditor(flow, inspector);
  const inbound = step(flow, source, actions);
  bind(inbound, { kind: "source", node: source });
  path.append(inbound);
  const port = flow.receivePort(source);
  if (port) {
    const item = card("Receive Port", port.name, actions, port.link);
    if (!port.link) item.append(html("span", "Verified later"));
    for (const ref of port.link ? flow.uses(port.link.entry) : []) {
      item.append(html("span", (ref.names ?? ref.key.join(".")) + " · " + ref.name));
    }
    path.append(wire("Receive"), item);
    if (!port.link) return;
  }
  const branchPicker = (index: number, items: Step[], selected?: Step) => {
    const labels = ["Choose a Subscription…", "No match · DMQ", ...items.map((s) => s.name)];
    picker(
      controls,
      index ? "If a Message is published" : "Subscription",
      labels,
      selected ? items.indexOf(selected) + 2 : unmatched ? 1 : 0,
      (i) => {
        const prior = branches.slice(0, index);
        if (i === 1) prior.push("");
        if (i > 1) prior.push(items[i - 2]!.id);
        update({ owner: owner.name, source: source.id, branches: prior });
      },
    );
  };
  controls.append(
    html("p", "Follow one matching branch. A Message can match several filters.", "hint"),
  );
  for (const [index, { branch, end }] of hops.entries()) {
    branchPicker(index, index ? flow.subscriptions : options, branch);
    const filter = card("Subscription", branch.name, actions, undefined, true);
    filter.title = "Edit Subscription and filter";
    filter.addEventListener("click", () => open(branch));
    bind(filter, { kind: "branch", node: branch });
    filter.classList.add("flow-filter");
    if (branch.summary) filter.append(html("code", branch.summary));
    path.append(
      wire(index ? "If the Work Process publishes a Message" : "Published Message"),
      filter,
      wire("When the filter matches"),
    );
    if (!end) {
      path.append(html("p", "Destination · Verified later"));
      return;
    }
    if (end.kind !== "work-process") {
      delivery(path, flow, end, actions, bind, ports.location);
      return;
    }
    path.append(step(flow, end, actions));
  }
  const next = hops.length ? flow.subscriptions : options;
  if (next.length) {
    branchPicker(hops.length, next);
    if (unmatched) {
      path.append(
        wire(hops.length ? "Published Message · no match" : "No match"),
        card("DMQ", "Unmatched Message", actions),
      );
      return;
    }
    path.append(html(
      "p",
      hops.length
        ? "A Work Process may wait or finish. Choose a Subscription to explore a published Message."
        : "Choose a Subscription to follow a matching Message.",
      "hint",
    ));
  } else {
    path.append(wire("No Subscription"), html("strong", "Unmatched Message · DMQ"));
  }
}
