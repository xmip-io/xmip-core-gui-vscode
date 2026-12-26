// Portable headless webview test. No browser, extension host or network required.
class ElementStub {
  readonly children: ElementStub[] = [];
  readonly listeners = new Map<string, () => void>();
  readonly classList = { add: () => {}, remove: () => {} };
  title = "";
  className = "";
  textContent = "";
  value = "";
  disabled = false;
  draggable = false;
  constructor(text = "", value = "") {
    this.textContent = text;
    this.value = value;
  }
  addEventListener(type: string, handler: () => void): void {
    this.listeners.set(type, handler);
  }
  dispatch(type: string): void {
    const handler = this.listeners.get(type);
    if (!handler) throw new Error("Missing " + type);
    Reflect.apply(handler, this, [{ preventDefault() {}, stopPropagation() {} }]);
  }
  append(...items: ElementStub[]): void {
    this.children.push(...items);
  }
  replaceChildren(...items: ElementStub[]): void {
    this.children.splice(0, Infinity, ...items);
  }
  setAttribute(): void {}
  before(): void {}
  focus(): void {}
  querySelector(): null {
    return null;
  }
}

const controls = new Map<string, ElementStub>();
function element(id: string): ElementStub {
  if (!controls.has(id)) controls.set(id, new ElementStub());
  return controls.get(id)!;
}

const messages: unknown[] = [];
Object.assign(globalThis, {
  acquireVsCodeApi: () => ({
    getState: () => undefined,
    postMessage: (message: unknown) => messages.push(message),
    setState() {},
  }),
  document: {
    createElement: () => new ElementStub(),
    getElementById: element,
  },
  Option: ElementStub,
});

const web = "../webview/";
const canvas = await import(web + "canvas.js");
const routes = await import(web + "routeTools.js");
const settingsView = { kind: "cluster", entries: Array(9) };
const nodes = { kind: "node" };
const artifacts = canvas.artifactViews([settingsView, nodes]);
if (artifacts.length !== 1 || artifacts[0] !== nodes) {
  throw new Error("The open file is not an artifact in its own toolbox or canvas");
}
const { groups } = await import(web + "toolboxes.js");
const { accepts, placement } = await import(web + "context.js");
if (Object.keys(groups).join() !== "Receive,Process,Send,Parties") {
  throw new Error("Missing contextual palettes");
}
const receiving = {
  view: { kind: "receive-port" },
  entry: { section: ["xmip_applications", "A", "receive_ports", "In"] },
};
const sending = { ...receiving, view: { kind: "send-port" } };
const location = { kind: "receive-location", places: [] };
if (!accepts(location, receiving) || accepts(location, sending)) {
  throw new Error("Location offered to the wrong port");
}
const transform = {
  kind: "transformation",
  places: [
    { section: ["xmip_applications", "B", "transformations"] },
    { section: ["xmip_applications", "A", "transformations"] },
  ],
};
if (placement(transform, receiving) !== 1) throw new Error("Wrong design section");
let chosen = 0;
const item: ElementStub = canvas.artifactTool("Port", () => {
  chosen += 1;
});
const board = element("board");
board.dispatch("drop");
if (Number(chosen) !== 0) throw new Error("External drop accepted");
item.dispatch("dragstart");
board.dispatch("drop");
board.dispatch("drop");
if (Number(chosen) !== 1) throw new Error("Tool should open once");
item.dispatch("click");
if (Number(chosen) !== 2) throw new Error("Click should open the same tool");
const bar = new ElementStub();
const target = new ElementStub();
let linked = "";
routes.subscriptions(bar, {
  nodes: [{ name: "Orders", filter: {} }, { name: "Invoices", target: true }],
}, () => {});
routes.destination(target, (name: string) => {
  linked += name;
});
if (bar.children.length !== 2) throw new Error("Only subscriptions can be dragged");
bar.children[1]!.dispatch("dragstart");
target.dispatch("drop");
target.dispatch("drop");
if (linked !== "Orders") throw new Error("Route should connect once");
canvas.problems([{ error: true, line: 7, message: "Missing binding" }]);
element("issues").children[1]!.dispatch("click");
if (JSON.stringify(messages) !== "[{\"type\":\"text\",\"line\":7}]") {
  throw new Error("Diagnostic must navigate to its source");
}
canvas.problems([]);
if (element("issues").children.length !== 0) throw new Error("Old diagnostic remained");
const draft = await import(web + "draft.js");
const dom = await import(web + "dom.js");
dom.drawing(8, true);
const panel = new ElementStub();
draft.addForm(panel, {
  kind: "receive-port",
  title: "Receive Port",
  places: [],
  starts_section: true,
});
panel.children[1]!.value = "Orders in";
panel.children[3]!.value = "Orders";
panel.children[4]!.dispatch("click");
const start = { owner: "Orders", kind: "receive-port", name: "Orders in" };
const request = { type: "edit", edit: { design: { "start-section": start } }, version: 8 };
if (JSON.stringify(messages.at(-1)) !== JSON.stringify(request)) {
  throw new Error("Starting a port must send one revision-bound design edit");
}
const identity = new ElementStub();
canvas.identities(
  identity,
  "Supplier",
  [{ mechanism: "api-key", purpose: "receive", value: "primary", secret: "shared" }],
  ["parties", "Supplier"],
);
const fields = identity.children[0]!.children;
fields[1]!.value = "both";
fields[3]!.dispatch("click");
const answer = JSON.stringify(messages.at(-1));
if (!answer.includes("\"secret\":\"shared\"") || !answer.includes("\"purpose\":\"both\"")) {
  throw new Error("Changing direction lost the reference");
}
const marks = await import(web + "verification.js");
const holder = ["nodes", "A", "send_port_groups", "Group"];
const key = ["send_ports"];
const refs = [0, 1].map(index => ({ holder, key, index, name: "Orders" }));
marks.snapshot(8, [...refs, { holder, key }, { holder: ["nodes", "B"], key, name: "Orders" }]);
const row = new ElementStub();
const input = new ElementStub();
marks.indicators(row, input, holder, key);
if (row.children.length !== 4) throw new Error("Wrong scope or empty slot marked");
const first = row.children[0]!;
const second = row.children[2]!;
function expectMark(control: ElementStub, status: string, word: string): void {
  if (
    control.children[0]?.className !== "resource-mark " + status || !control.title.includes(word)
  ) {
    throw new Error("Unexpected verification status " + control.title);
  }
}
expectMark(first, "pending", "Verified later");
first.dispatch("click");
if (JSON.stringify(messages.at(-1)) !== JSON.stringify({ type: "verify", version: 8, id: 0 })) {
  throw new Error("Check must identify only the reference and revision");
}
marks.checked({ version: 8, id: 0, status: "mockup", reason: "" });
marks.checked({ version: 8, id: 1, status: "actual", reason: "" });
marks.checked({ version: 7, id: 0, status: "actual", reason: "" });
expectMark(first, "mockup", "Verified with mockup");
expectMark(second, "actual", "Verified");
input.value = "changed";
input.dispatch("input");
expectMark(second, "pending", "Verified later");
if (!second.disabled) throw new Error("Local edits cannot check old references");
marks.invalidate();
marks.checked({ version: 8, id: 1, status: "actual", reason: "" });
expectMark(second, "pending", "Verified later");
// Exercise the host side of the check on both platforms without a VS Code installation.
const { Session, verification } = await import(web + "../verification.js");
const session = new Session(() => true);
const resource = { holder, key, index: 0, name: "Orders", names: "Send Port" };
session.load(9, { references: [resource] });
marks.snapshot(9, [resource]);
const resultRow = new ElementStub();
marks.indicators(resultRow, new ElementStub(), holder, key);
const mark = resultRow.children[0]!;
const check = () => session.verify({ version: 9 }, { postMessage: marks.checked }, 9, 0);
for (const against of ["mockup", "actual"]) {
  const registration = verification.registerResourceCheck(
    "Send Port",
    async (_doc: unknown, ref: typeof resource) => {
      return { passed: ref.name === "Orders" && ref.index === 0, against };
    },
  );
  await check();
  expectMark(mark, against, against === "actual" ? "Verified" : "Verified with mockup");
  registration.dispose();
}
await check();
expectMark(mark, "pending", "Verified later");
const section = ["parties", "Supplier"];
const identities = [{
  mechanism: "api-key",
  purpose: "receive",
  value: "primary",
  secret: "shared",
}];
const snapshot = session.load(10, { views: [{ entries: [{ section, identities }] }] });
marks.snapshot(10, snapshot.references);
const party = new ElementStub();
canvas.identities(party, "Supplier", identities, section);
const parts = party.children[0]!.children;
expectMark(parts[3]!, "pending", "Verified later");
marks.checked({ version: 10, id: 0, status: "mockup", reason: "" });
expectMark(parts[3]!, "mockup", "Verified with mockup");
parts[1]!.value = "both";
parts[1]!.dispatch("change");
expectMark(parts[3]!, "pending", "Verified later");
console.log("Canvas gestures, design edits, diagnostics and resource verification passed");
export {};
