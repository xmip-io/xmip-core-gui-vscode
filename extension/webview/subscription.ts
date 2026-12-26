// The flow edits the same Subscription and filter model as the route editor.
// A filter stays private to this form until the server accepts the whole change.
import { button, edit, host, html, tell } from "./dom.js";
import { everything, type Part, part } from "./filter.js";
import type { Flow, Step } from "./flow.js";
import type { Routes } from "./routes.js";

let serial = 0;
let creating: { owner: string; name: string } | undefined;

export function createdSubscription(routes?: Routes) {
  const request = creating;
  creating = undefined;
  if (!request || routes?.application !== request.owner) return;
  return routes.nodes.find((s) => s.kind === "subscription" && s.name === request.name);
}

let reading: { ticket: number; accept(rows: Part | string): void } | undefined;

export function readFilter(ticket: number, rows: Part | string): void {
  if (reading?.ticket !== ticket) return;
  const { accept } = reading;
  reading = undefined;
  accept(rows);
}

function field(title: string, control: HTMLElement) {
  const label = html("label", title);
  label.append(control);
  return label;
}

export function subscriptionTools(path: HTMLElement, routes: Routes, flow: Flow) {
  const toolbar = html("div", undefined, "subscription-tools");
  const panel = html("section", undefined, "subscription-editor");
  panel.hidden = true;
  path.append(toolbar, panel);
  function open(branch?: Step) {
    reading = undefined;
    tell("");
    const id = html("input");
    id.value = branch?.name ?? "";
    id.readOnly = !!branch;
    id.placeholder = "Subscription ID";
    const destination = html("select");
    const previous = branch && flow.destination(branch);
    destination.append(new Option("Choose a destination…", ""));
    for (const node of flow.destinations) {
      destination.append(new Option(node.title + " · " + node.name, node.id));
    }
    destination.value = previous?.id ?? "";
    const rows = html("div");
    let working = structuredClone(branch?.filter ?? everything());
    const expression = html("textarea");
    expression.placeholder = "MessageType = 'Order' and Amount > 1000";
    expression.spellcheck = false;
    let dirty = false;
    const textMode = button("Edit as text", () => {
      if (!dirty) return showText(branch?.summary ?? "");
      const ticket = ++serial;
      reading = {
        ticket,
        accept(value) {
          if (typeof value === "string" && rows.isConnected) showText(value);
        },
      };
      host.postMessage({ type: "filterText", ticket, structure: working });
    });
    function showText(value: string) {
      expression.value = value;
      rows.hidden = true;
      textMode.hidden = true;
      textArea.hidden = false;
      expression.focus();
    }
    const textArea = html("div");
    textArea.hidden = true;
    textArea.append(
      field("Filter expression", expression),
      button("Read text", () => {
        const requested = expression.value;
        const ticket = ++serial;
        reading = {
          ticket,
          accept(value) {
            if (!expression.isConnected || expression.value !== requested) return;
            if (typeof value === "string") return;
            tell("");
            dirty = true;
            working = value;
            draw();
          },
        };
        host.postMessage({ type: "filterStructure", filter: requested, ticket });
      }),
      button("Cancel text", () => {
        reading = undefined;
        draw();
      }),
    );
    function draw() {
      rows.hidden = false;
      textMode.hidden = false;
      textArea.hidden = true;
      rows.replaceChildren(part(working, (value) => {
        working = value ?? everything();
        changed();
      }, {
        operators: routes.operators,
        kinds: routes.kinds,
        structural: changed,
        typed: modified,
      }));
      if (working.shape === "group" && working.join === "and" && !working.parts.length) {
        rows.append(html("p", "Empty filter · matches every Message", "hint"));
      }
    }
    function modified() {
      reading = undefined;
      dirty = true;
    }
    function changed() {
      modified();
      draw();
    }
    function save() {
      const name = branch?.name ?? id.value.trim();
      if (!name || (!branch && flow.subscriptions.some((s) => s.name === name))) {
        tell("Enter a unique Subscription ID.", true);
        id.focus();
        return;
      }
      const target = flow.destinations.find((node) => node.id === destination.value);
      if (!target) {
        tell("Choose a Work Process, Send Port or Send Port Group.", true);
        destination.focus();
        return;
      }
      if (!textArea.hidden) {
        tell("Read the expression into rows before applying the filter.", true);
        expression.focus();
        return;
      }
      const wrap = (change: object) => ({
        application: { application: routes.application, edit: change },
      });
      const filter = wrap({ "set-filter": { subscription: name, filter: working } });
      const link = branch
        ? flow.connect(branch, target)
        : wrap({ "add-subscription": { id: name, target: target.id } });
      if (!branch) creating = { owner: routes.application, name };
      if (branch && !dirty && !link) return cancel.click();
      if (link && branch && !dirty) edit(link);
      else if (link) edit(link, filter);
      else edit(filter);
    }
    const cancel = button("Cancel", () => {
      reading = undefined;
      panel.replaceChildren();
      panel.hidden = true;
      tell("");
    });
    panel.hidden = false;
    panel.replaceChildren(
      html("h3", branch ? "Edit Subscription" : "New Subscription"),
      field("Subscription ID", id),
      field("Destination", destination),
      html("h4", "Filter"),
      rows,
      textMode,
      textArea,
      html("p", "This Subscription applies to the whole integration.", "hint"),
      button(branch ? "Apply changes" : "Create Subscription", save),
      cancel,
    );
    draw();
    panel.scrollIntoView({ block: "nearest" });
    (branch ? destination : id).focus();
  }
  toolbar.append(button("New Subscription", () => open()));
  if (flow.subscriptions.length) {
    const list = html("select");
    list.setAttribute("aria-label", "Edit a Subscription");
    list.append(new Option("Edit Subscription…", ""));
    for (const item of flow.subscriptions) list.append(new Option(item.name, item.id));
    list.onchange = () => {
      const branch = flow.subscriptions.find((item) => item.id === list.value);
      if (branch) open(branch);
      list.selectedIndex = 0;
    };
    toolbar.append(list);
  }
  return open;
}
