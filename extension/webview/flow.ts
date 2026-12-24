// Trace only the authored graph for one integration. A subscription is a
// conditional branch, never evidence that a particular Message matched it.
import type { Target } from "./context.js";
import type { Entry, View } from "./designer.js";
import type { Routes } from "./routes.js";
import type { Reference } from "./verification.js";

export type Step = Routes["nodes"][number];

export interface Selection {
  owner: string;
  source: string;
  branches: string[];
}

export function integrations(views: readonly View[]): Entry[] {
  return views.find((v) => v.kind === "route")?.entries.filter(
    (e) => e.routes || e.section[0] === "xmip_applications",
  ) ?? [];
}

export function integrationFlow(
  owner: Entry,
  views: readonly View[],
  references: readonly Reference[],
) {
  const routes = owner.routes!;
  const nodes = new Map(routes.nodes.map((node) => [node.id, node]));
  const sources = routes.nodes.filter((node) => node.kind === "receive-location");
  const subscriptions = routes.nodes.filter((node) => node.kind === "subscription");
  const edges = new Map<string, Step[]>();
  for (const edge of routes.edges) {
    const next = nodes.get(edge.to);
    if (!next) continue;
    const key = JSON.stringify([edge.from, edge.kind]);
    const list = edges.get(key) ?? [];
    list.push(next);
    edges.set(key, list);
  }
  function next(node: Step, kind: string): Step[] {
    return edges.get(JSON.stringify([node.id, kind])) ?? [];
  }

  const ports: Entry[] = [];
  const paths = new Map<string, Target>();
  const entries = new Map<string, Target>();
  const local = (section: readonly string[]) =>
    section.length === owner.section.length + 2
    && owner.section.every((part, i) => section[i] === part);
  for (const view of views) {
    for (const entry of view.entries) {
      if (!local(entry.section)) continue;
      if (view.kind === "receive-port") ports.push(entry);
      paths.set(JSON.stringify(entry.section), { view, entry });
      entries.set(JSON.stringify([view.kind, entry.name]), { view, entry });
    }
  }
  const refs = new Map<Entry, Reference[]>();
  for (const ref of references) {
    if (!ref.name) continue;
    const entry = paths.get(JSON.stringify(ref.holder))?.entry;
    if (!entry) continue;
    const list = refs.get(entry) ?? [];
    list.push(ref);
    refs.set(entry, list);
  }
  const target = (node: Step) => entries.get(JSON.stringify([node.kind, node.name]));
  const uses = (entry: Entry) => refs.get(entry) ?? [];
  function receivePort(source: Step) {
    const location = target(source);
    const ref = location && uses(location.entry).find((r) => r.key[0] === "receive_port");
    return ref && { name: ref.name!, link: ref.target && paths.get(JSON.stringify(ref.target)) };
  }
  const destination = (branch: Step) => next(branch, "routes")[0];
  const members = (group: Step) => next(group, "gathers");
  const offered = (source: Step) => next(source, "publishes");

  // Each additional hop is explicitly selected. Cyclic subscriptions never
  // cause traversal on their own, even when a Work Process resumes itself.
  function trace(source: Step, ids: readonly string[]) {
    const hops: { branch: Step; end: Step | undefined }[] = [];
    let options = offered(source);
    for (const id of ids) {
      const branch = options.find((option) => option.id === id);
      if (!branch) break;
      const end = destination(branch);
      hops.push({ branch, end });
      if (end?.kind !== "work-process") break;
      options = subscriptions;
    }
    return hops;
  }
  const destinations = routes.nodes.filter((node) => node.target);
  function connect(branch: Step, end: Step) {
    if (!subscriptions.includes(branch) || !destinations.includes(end)) return;
    if (destination(branch) === end) return;
    const edit = { connect: { subscription: branch.name, target: end.id } };
    return { application: { application: routes.application, edit } };
  }
  function link(source: Step, port: Entry) {
    const location = target(source);
    if (!location || !sources.includes(source) || !ports.includes(port)) return;
    if (receivePort(source)?.name === port.name) return;
    return fieldEdit(location.entry, "receive_port", port.name);
  }
  return {
    sources,
    subscriptions,
    target,
    uses,
    receivePort,
    destination,
    members,
    offered,
    trace,
    ports,
    destinations,
    connect,
    link,
  };
}

export type Flow = ReturnType<typeof integrationFlow>;

// The Set command takes a TOML literal. For strings and lists of strings
// JSON quoting also works in TOML, except for an unescaped DEL.
function fieldEdit(entry: Entry, key: string, names: string | string[]) {
  const quote = (name: string) => JSON.stringify(name).replaceAll("\x7f", "\\u007f");
  const value = typeof names === "string" ? quote(names) : "[" + names.map(quote).join(", ") + "]";
  return { set: { section: entry.section, key: [key], value } };
}

export function reorder(port: Entry, from: number, to: number) {
  const order = [...(port.delivery_order ?? [])];
  if (from === to || order[from] === undefined || order[to] === undefined) return;
  const [name] = order.splice(from, 1);
  order.splice(to, 0, name!);
  return fieldEdit(port, "send_locations", order);
}

// An implicit Location named after the Port has no list element to edit.
// For explicit lists let the server preserve the other elements and comments.
export function locationReference(port: Entry, name: string, next: string) {
  const order = port.delivery_order ?? [];
  const index = order.indexOf(name);
  if (!next.trim() || order.includes(next) || index < 0) return;
  const key = "send_locations";
  const list = port.fields.find((f) => f.key.length === 1 && f.key[0] === key);
  if (!list || /^\[\s*\]$/.test(list.value)) return fieldEdit(port, key, [next]);
  return { refer: { section: port.section, key: [key], index, name: next } };
}
