// The canvas renders one server snapshot. A gesture prepares a draft.
// Only an explicit edit changes the shared text document.
import { accepts, type Target } from "./context.js";
import type { Entry, View } from "./designer.js";
import { button, byId, edit, host, html, tell } from "./dom.js";
import { relationshipMap } from "./relationshipMap.js";
import { relationships } from "./relationships.js";
import { indicators, type Reference } from "./verification.js";

const board = byId("board");
const find = byId("find") as HTMLInputElement;
const issues = byId("issues");
export interface Issue {
  readonly line: number;
  readonly error: boolean;
  readonly message: string;
}

export function problems(list: readonly Issue[]): void {
  issues.replaceChildren();
  if (list.length === 0) return;
  const errors = list.filter((one) => one.error).length;
  issues.append(html("strong", `${errors} errors · ${list.length - errors} warnings`));
  for (const one of list) {
    const label = `${one.error ? "Error" : "Warning"} · ${one.line + 1} · ${one.message}`;
    const link = button(label, () => {
      host.postMessage({ type: "text", line: one.line });
    });
    link.className = one.error ? "error" : "warning";
    issues.append(link);
  }
}

byId("bar").append(button("Open text beside", () => host.postMessage({ type: "text" })));

type Use = (target?: Target) => void;
let dragged: { use: Use; view?: View | undefined } | undefined;
export const cards = new Map<HTMLElement, Target>();

export function tool(label: string, use: Use, view?: View): HTMLButtonElement {
  const item = button(label, () => use());
  item.draggable = true;
  item.addEventListener("dragstart", (event) => {
    dragged = { use, view };
    for (const [card, target] of cards) {
      if (view ? accepts(view, target) : card.getAttribute("aria-pressed") === "true") {
        card.classList.add("compatible");
      }
    }
    event.dataTransfer?.setData("application/x-xmip-tool", "tool");
    board.classList.add("target");
  });
  item.addEventListener("dragend", clearDrag);
  return item;
}

function clearDrag(): void {
  dragged = undefined;
  for (const card of cards.keys()) card.classList.remove("compatible");
  board.classList.remove("target");
}

board.addEventListener("dragover", (event) => {
  if (dragged) event.preventDefault();
});
board.addEventListener("drop", (event) => {
  event.preventDefault();
  const action = dragged;
  const card = (event.target as HTMLElement | undefined)?.closest<HTMLElement>(
    ".artifact, .relation, .flow-card",
  );
  const target = card && cards.get(card);
  const invalid = card && !card.classList.contains("compatible");
  clearDrag();
  if (!action) return;
  if (invalid) {
    tell("Drop on a highlighted artifact or an empty part of the canvas.", true);
    return;
  }
  action.use(target ?? undefined);
});

export function artifactTool(label: string, choose: Use, view?: View): HTMLButtonElement {
  const item = tool(label, (target) => {
    choose(target);
    const input = byId("view").querySelector<HTMLInputElement>("input:not([type=hidden])");
    input?.focus();
  }, view);
  item.title = "Drag onto the canvas or a highlighted artifact, or click to add";
  return item;
}

// The open file owns the settings. Only its artifacts belong on the board.
export function artifactViews(views: readonly View[]): View[] {
  return views.filter((view) => view.kind !== "cluster");
}

let disconnect: (() => void) | undefined;

export function clearCanvas(): void {
  clearDrag();
  disconnect?.();
  disconnect = undefined;
  find.oninput = null;
  cards.clear();
}

export function canvas(
  views: readonly View[],
  current: View,
  selected: Entry | undefined,
  references: readonly Reference[],
  open: (view: View, entry?: Entry) => void,
): void {
  clearCanvas();
  if (selected?.routes) return;
  const graph = relationships(views, references);
  const draw = (): void => {
    const query = find.value.trim().toLowerCase();
    disconnect?.();
    disconnect = undefined;
    cards.clear();
    board.replaceChildren();
    let focus: Target | undefined;
    if (selected && graph.has(selected)) {
      focus = { view: current, entry: selected };
    } else if (!query && current.kind === "cluster") {
      // Preview one connected artifact before the first selection.
      outer: for (const view of views) {
        for (const entry of view.entries) {
          const links = graph.get(entry);
          if (!links || (!links.uses.length && !links.usedBy.length)) continue;
          focus ??= { view, entry };
          if (links.uses.length && links.usedBy.length) {
            focus = { view, entry };
            break outer;
          }
        }
      }
    }
    const links = focus && graph.get(focus.entry);
    if (focus && links) disconnect = relationshipMap(board, focus, links, open, cards);
    const hint = html(
      "p",
      "Drag a tool here or onto a highlighted card. Click a card for related tools.",
      "hint",
    );
    board.append(hint);
    let count = 0;
    for (const view of views) {
      const entries = view.entries.filter((item) =>
        [view.title, item.scope, item.name].some((word) => word.toLowerCase().includes(query))
      );
      if (!entries.length && (view !== current || query)) continue;
      const group = html("section", undefined, "lane");
      const heading = button(`${view.title} · ${entries.length}`, () => open(view));
      heading.className = "lane-title";
      group.append(heading);
      for (const entry of entries) {
        const card = button(entry.name, () => open(view, entry));
        cards.set(card, { view, entry });
        card.className = "artifact";
        card.setAttribute("aria-pressed", String(entry === selected));
        card.title = entry.section.join(".");
        if (entry.scope && entry.scope !== entry.name) card.append(html("small", entry.scope));
        const linked = graph.get(entry);
        if (linked && (linked.usedBy.length || linked.uses.length)) {
          const badge = html("small", String(linked.usedBy.length + linked.uses.length), "links");
          badge.title = `Used by ${linked.usedBy.length} · Uses ${linked.uses.length}`;
          badge.setAttribute("aria-label", badge.title);
          card.append(badge);
        }
        const warnings = [...(entry.problems ?? []), ...(entry.routes?.problems ?? [])];
        if (warnings.length) {
          const badge = html("small", `⚠ ${warnings.length}`, "warning");
          badge.title = warnings.join("\n");
          card.append(badge);
        }
        group.append(card);
      }
      board.append(group);
      count += entries.length;
    }
    if (!count) hint.textContent = query ? "No matching artifacts." : "Choose a tool to begin.";
    if (!query || focus) board.scrollTop = 0;
  };
  find.oninput = draw;
  draw();
}

export interface Identity {
  readonly purpose: string;
  readonly mechanism: string;
  readonly value: string;
  readonly secret?: string;
}

/** A change of direction is one identity edit. Never handle Secret material. */
export function identities(
  parent: HTMLElement,
  party: string,
  items: readonly Identity[],
  section: readonly string[],
): void {
  for (const [index, identity] of items.entries()) {
    const form = html("fieldset");
    form.append(html("legend", `${identity.mechanism} · ${identity.value}`));
    const direction = html("select");
    direction.setAttribute("aria-label", "Identity direction");
    for (
      const [word, label] of Object.entries({ receive: "Incoming", send: "Outgoing", both: "Both" })
    ) {
      direction.append(new Option(label, word));
    }
    direction.value = identity.purpose;
    const secret = html("input");
    secret.placeholder = "Secret name only";
    secret.setAttribute("aria-label", "Secret reference");
    secret.value = identity.secret ?? "";
    const guidance = html("p", "", "warning");
    guidance.setAttribute("role", "status");
    const apply = button("Apply identity", () => {
      edit({
        "party-identity": {
          party,
          index,
          mechanism: identity.mechanism,
          value: identity.value,
          purpose: direction.value,
          secret: secret.value.trim() || null,
        },
      });
    });
    const check = (): void => {
      apply.disabled = direction.value !== "receive" && !secret.value.trim();
      guidance.textContent = apply.disabled
        ? "Choose a Secret for outgoing proof."
        : direction.value === "both"
        ? "This Secret will be used in both directions."
        : "";
    };
    direction.onchange = check;
    secret.oninput = check;
    check();
    form.append(direction, secret);
    indicators(form, secret, section, ["identities", String(index), "secret"], direction);
    form.append(apply, guidance);
    parent.append(form);
  }
}
