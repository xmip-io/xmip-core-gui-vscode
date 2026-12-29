// The Properties, a view of its own: what is selected on the canvas in front,
// a part of the cluster's design (inspector.ts) or a step of a Work Process's
// drawing (properties.ts). A change is sent as the canvas would send it, at
// the revision the canvas shows.

import * as design from "./design.js";
import { front, type ToProperties } from "./docked.js";
import { byId, host, html, revised, tell, themed } from "./dom.js";
import { readFilter } from "./filterForm.js";
import { inspect, reach } from "./inspector.js";
import { forgetTyped } from "./kept.js";
import type { Section, Views } from "./model.js";
import { drawPicked } from "./portForm.js";
import { drawProperties } from "./properties.js";
import { checked, clearVisible, invalidate, snapshot } from "./verification.js";

const panel = byId("view");
let views: Views | undefined;
/** Which design is shown, and at which revision. */
let told = "";
/** What is shown of it. */
let showing = "";
/** The field to reach once the page has the keyboard. */
let awaited: (() => void) | undefined;

/** What of the panel takes the keyboard. */
function reached(): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>("input, select, textarea, button")];
}

/** The panel drawn anew: the field the keyboard is in keeps it, by its key or its place. */
function drawn(what: string, draw: () => void): void {
  const on = document.hasFocus() ? document.activeElement : null;
  const row = on?.closest<HTMLElement>("[data-key]")?.dataset["key"];
  const at = reached().findIndex((one) => one === on);
  const top = what === showing ? panel.scrollTop : 0;
  showing = what;
  clearVisible();
  tell("");
  draw();
  panel.scrollTop = top;
  if (on === null || at < 0) return;
  const keyed = reached().find((one) =>
    row !== undefined && one.closest<HTMLElement>("[data-key]")?.dataset["key"] === row
  );
  const placed = reached()[at];
  const again = keyed ?? (placed?.tagName === on.tagName ? placed : undefined);
  again?.focus({ preventScroll: true });
}

function nothing(
  said = "Open a cluster design or a Work Process, and select something in it.",
): void {
  drawn("", () => {
    panel.replaceChildren(html("p", said, "hint"));
  });
}

function chosen(from: Views, selected: readonly string[], setting: Section | undefined): void {
  design.selects(selected);
  drawn(JSON.stringify([selected, setting]), () => {
    inspect(from, setting);
  });
}

window.addEventListener("message", (event: MessageEvent<ToProperties>) => {
  const message = event.data;
  switch (message.type) {
    case "design": {
      const { version } = message;
      views = message.views;
      snapshot(version, views.references ?? []);
      revised(version, views.views.some((view) => view.starts_section === true));
      design.holds(views.canvas);
      const now = `${views.named.title} ${version}`;
      if (told !== "" && told !== now) forgetTyped();
      told = now;
      return;
    }
    case "chosen":
      if (views !== undefined) chosen(views, message.selected, message.setting);
      return;
    case "diagram": {
      const { answer, chosen: step, ports, picked, version = 0 } = message;
      if (ports !== undefined) revised(version, false);
      drawn(picked?.id ?? step ?? answer.process, () => {
        const held = ports !== undefined && picked !== undefined && drawPicked(ports, picked);
        if (!held) drawProperties(answer, step);
      });
      return;
    }
    case "nothing":
      nothing(message.said);
      return;
    case "reach": {
      const { section = [], key = [] } = message;
      awaited = document.hasFocus() ? undefined : () => {
        reach(section, key);
      };
      reach(section, key);
      return;
    }
    case "refused":
      tell(message.reason, true);
      return;
    case "invalidate":
      invalidate();
      return;
    case "verification":
      checked(message);
      return;
    case "filterText":
      readFilter(message.ticket, message.answer.text);
      return;
    case "filterStructure":
      readFilter(message.ticket, message.answer);
      return;
    default:
      return message satisfies never;
  }
});

window.addEventListener("focus", () => {
  const now = awaited;
  awaited = undefined;
  if (document.activeElement === document.body) now?.();
});

window.addEventListener("keydown", (event) => {
  // In a field, Escape gives up what was typed (inspector.ts).
  if (event.key !== "Escape" || event.target instanceof HTMLInputElement) return;
  event.preventDefault();
  front();
});

themed();
nothing();
host.postMessage({ type: "ready" });
