// Only subscriptions and targets identified by this route's server answer
// take part. Never deserialize a drop from the file manager or another tab.
import { button, html } from "./dom.js";
import type { Routes } from "./routes.js";

let subscription: string | undefined;

export function subscriptions(
  bar: HTMLElement,
  shown: Routes,
  select: (id: string) => void,
): void {
  subscription = undefined;
  const sources = shown.nodes.filter((node) => node.filter !== undefined);
  if (!sources.length) return;
  bar.append(html("span", "Drag a subscription to a destination", "label"));
  for (const source of sources) {
    const item = button(source.name, () => select(source.id));
    item.draggable = true;
    item.addEventListener("dragstart", (event) => {
      subscription = source.name;
      event.dataTransfer?.setData("application/x-xmip-subscription", "route");
    });
    item.addEventListener("dragend", () => {
      subscription = undefined;
    });
    bar.append(item);
  }
}

export function destination(group: SVGElement, connect: (name: string) => void): void {
  group.addEventListener("dragover", (event) => {
    if (subscription !== undefined) {
      event.preventDefault();
      group.classList.add("reachable");
    }
  });
  group.addEventListener("dragleave", () => group.classList.remove("reachable"));
  group.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const name = subscription;
    subscription = undefined;
    if (name !== undefined) connect(name);
  });
}
