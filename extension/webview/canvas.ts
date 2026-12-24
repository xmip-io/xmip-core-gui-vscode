// The canvas renders one server snapshot. A gesture prepares a draft.
// Only an explicit edit changes the shared text document.
import type { Entry, View } from "./designer.js";
import { button, byId, edit, host, html } from "./dom.js";
import { indicators } from "./verification.js";

const board = byId("board");
const find = byId("find") as HTMLInputElement;
const issues = byId("issues");
const tools = html("section", undefined, "tools");
byId("kinds").before(tools);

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

let dragged: (() => void) | undefined;

function tool(label: string, use: () => void): HTMLButtonElement {
  const item = button(label, use);
  item.draggable = true;
  item.addEventListener("dragstart", (event) => {
    dragged = use;
    event.dataTransfer?.setData("application/x-xmip-tool", "tool");
    board.classList.add("target");
  });
  item.addEventListener("dragend", clearDrag);
  return item;
}

function clearDrag(): void {
  dragged = undefined;
  board.classList.remove("target");
}

board.addEventListener("dragover", (event) => {
  if (dragged) event.preventDefault();
});
board.addEventListener("drop", (event) => {
  event.preventDefault();
  const use = dragged;
  clearDrag();
  use?.();
});

export function artifactTool(label: string, choose: () => void): HTMLButtonElement {
  return tool(label, () => {
    choose();
    const input = byId("view").querySelector("input");
    input?.focus();
  });
}

export function canvas(
  views: readonly View[],
  current: View,
  selected: Entry | undefined,
  open: (view: View, entry?: Entry) => void,
): void {
  clearDrag();
  tools.replaceChildren();
  const offers = selected?.offered ?? [];
  if (offers.length > 0) {
    tools.append(html("h3", selected?.name));
    for (const offer of offers) {
      const field = tool(offer.key + (offer.required ? " *" : ""), () => {
        const key = byId("field-key") as HTMLInputElement;
        key.value = offer.key;
        key.dispatchEvent(new Event("input"));
        byId("field-value").focus();
      });
      field.title = offer.meaning ?? offer.kind;
      tools.append(field);
    }
  }
  const draw = (): void => {
    const query = find.value.trim().toLowerCase();
    board.replaceChildren();
    const hint = html("p", "Drag a tool here or select it to edit its properties.", "hint");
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
        card.className = "artifact";
        card.setAttribute("aria-pressed", String(entry === selected));
        card.title = entry.section.join(".");
        if (entry.scope) card.append(html("small", entry.scope));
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
    if (!query) {
      board.querySelector("[aria-pressed=\"true\"]")?.scrollIntoView({ block: "nearest" });
    }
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
