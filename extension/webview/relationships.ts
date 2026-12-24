// A relationship is an authored reference, never a guess from matching
// labels. Build a fresh index for this document revision only.
import type { Target } from "./context.js";
import type { Entry, View } from "./designer.js";
import type { Reference } from "./verification.js";

export interface Neighbour {
  title: string;
  name: string;
  scope: string;
  link?: Target;
  deferred?: boolean;
}

export interface Connections {
  usedBy: Neighbour[];
  uses: Neighbour[];
}

export function relationships(views: readonly View[], references: readonly Reference[]) {
  const paths = new Map<string, Target | null>();
  const edges = new Map<Entry, Connections>();
  for (const view of views) {
    for (const entry of view.entries) {
      const key = JSON.stringify(entry.section);
      paths.set(key, paths.has(key) ? null : { view, entry });
      edges.set(entry, { usedBy: [], uses: [] });
    }
  }
  const lookup = (path: readonly string[]) => paths.get(JSON.stringify(path));
  const seen = new Set<string>();
  for (const ref of references) {
    if (!ref.name) continue;
    const subscription = ref.holder.at(-2) === "subscriptions";
    const source = lookup(subscription ? ref.holder.slice(0, -2) : ref.holder);
    if (!source) continue;
    const destination = ref.target && lookup(ref.target);
    if (source.entry === destination?.entry) continue;
    const key = JSON.stringify([ref.holder, ref.key, ref.index, ref.name, ref.target]);
    if (seen.has(key)) continue;
    seen.add(key);
    const field = ref.key.join(".").replaceAll("_", " ");
    const outgoing: Neighbour = {
      title: destination?.view.title ?? ref.names ?? field,
      name: ref.name,
      scope: destination?.entry.scope ?? field,
    };
    if (destination) {
      outgoing.link = destination;
      const incoming: Neighbour = {
        title: subscription ? "Subscription" : source.view.title,
        name: subscription ? ref.holder.at(-1)! : source.entry.name,
        scope: subscription ? source.entry.name : source.entry.scope,
        link: source,
      };
      edges.get(destination.entry)?.usedBy.push(incoming);
    } else if (!ref.target) {
      outgoing.deferred = true;
    }
    edges.get(source.entry)?.uses.push(outgoing);
  }
  for (const [entry, links] of edges) {
    entry.delivery_order?.forEach((name, index) => {
      links.uses.push({ title: "Send Location", name, scope: "Delivery order " + (index + 1) });
    });
  }
  return edges;
}
