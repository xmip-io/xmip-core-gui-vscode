import type { Target } from "./context.js";
import type { Entry, View } from "./designer.js";
import { button, html, svg } from "./dom.js";
import type { Connections, Neighbour } from "./relationships.js";

type Open = (view: View, entry: Entry) => void;

function tile(item: Neighbour, open: Open): HTMLElement {
  const link = item.link;
  const node = link ? button("", () => open(link.view, link.entry)) : html("div");
  node.className = "relation";
  if (link) node.title = "Open " + link.entry.section.join(".");
  node.append(html("small", item.title), html("strong", item.name));
  if (item.scope) node.append(html("small", item.scope));
  if (item.deferred) {
    node.classList.add("deferred");
    node.append(html("small", "Verified later"));
  }
  return node;
}

// Keep the curves in the gutters. Measure actual boxes after font changes,
// wrapping, and editor splits. One observer belongs to one visible diagram.
export function relationshipMap(
  parent: HTMLElement,
  focus: Target,
  links: Connections,
  open: Open,
  cards: Map<HTMLElement, Target>,
): () => void {
  const panel = html("section", undefined, "relationships");
  panel.setAttribute("aria-label", "Artifact relationships");
  const heading = html("div", undefined, "relation-head");
  heading.append(html("strong", "Relationships"), html("span", "Design references", "hint"));
  panel.append(heading);
  parent.append(panel);
  const { entry, view } = focus;
  if (!links.usedBy.length && !links.uses.length) {
    panel.append(html("p", "No recorded references for " + entry.name + ".", "hint"));
    return () => {};
  }
  const graph = html("div", undefined, "relation-graph");
  const wires = svg("svg", { "aria-hidden": "true" });
  graph.append(wires);
  const centre = tile(
    { title: view.title, name: entry.name, scope: entry.scope, link: focus },
    open,
  );
  cards.set(centre, focus);
  centre.classList.add("focus");
  const pairs: [HTMLElement, HTMLElement][] = [];
  function column(title: string, items: Neighbour[], before: boolean): void {
    if (!items.length) return;
    const group = html("div", undefined, "relation-column");
    group.append(html("small", title + " · " + items.length, "relation-label"));
    const list = html("div", undefined, "relation-list");
    list.addEventListener("scroll", () => draw(), { passive: true });
    group.append(list);
    for (const item of items) {
      const node = tile(item, open);
      if (item.link && item.title !== "Subscription") cards.set(node, item.link);
      list.append(node);
      pairs.push(before ? [node, centre] : [centre, node]);
    }
    graph.append(group);
  }
  column("Used by", links.usedBy, true);
  graph.append(centre);
  column("Uses", links.uses, false);
  panel.append(graph);
  const draw = () => {
    const bounds = graph.getBoundingClientRect();
    const curves: SVGElement[] = [];
    for (const [source, target] of pairs) {
      const a = source.getBoundingClientRect();
      const b = target.getBoundingClientRect();
      const x = a.right - bounds.left;
      const y = a.top + a.height / 2 - bounds.top;
      const end = b.left - bounds.left;
      const row = b.top + b.height / 2 - bounds.top;
      const item = source === centre ? target : source;
      const list = item.parentElement!.getBoundingClientRect();
      const anchor = bounds.top + (source === centre ? row : y);
      if (anchor < list.top || anchor > list.bottom) continue;
      const mid = (x + end) / 2;
      const d = `M${x} ${y} C${mid} ${y} ${mid} ${row} ${end} ${row}`;
      const line = svg("path", { d });
      if (target.classList.contains("deferred")) line.setAttribute("stroke-dasharray", "3 4");
      curves.push(line);
    }
    wires.replaceChildren(...curves);
  };
  const observer = new ResizeObserver(draw);
  observer.observe(graph);
  for (const [source, target] of pairs) {
    observer.observe(source);
    observer.observe(target);
  }
  return () => observer.disconnect();
}
