// Portable headless webview test. No browser, extension host or network required.
import assert from "node:assert/strict";
import { test } from "node:test";

class ElementStub {
  readonly children: ElementStub[] = [];
  readonly listeners = new Map<string, () => void>();
  readonly classList = { add: () => {}, remove: () => {}, toggle: () => {} };
  title = "";
  className = "";
  textContent = "";
  value = "";
  disabled = false;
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
const geometry = await import(web + "geometry.js");
const issues = await import(web + "issues.js");
const dom = await import(web + "dom.js");
const party = await import(web + "party.js");
const wording = await import(web + "wording.js");

const diagram = await import(web + "diagram.js");

const box = (id: string, x: number, y: number) => ({ id, x, y });

void test("an arrow goes to what lies straight ahead before what is nearer aside", () => {
  const parts = [box("aside", 90, 80), box("ahead", 160, 0), box("behind", -160, 0)];
  assert.equal(geometry.next(parts, { x: 0, y: 0 }, "ArrowRight").id, "ahead");
  assert.equal(geometry.next(parts, { x: 0, y: 0 }, "ArrowLeft").id, "behind");
  assert.equal(geometry.next(parts, { x: 0, y: 0 }, "ArrowUp"), undefined);
  assert.equal(geometry.next([], { x: 0, y: 0 }, "ArrowDown"), undefined);
});

void test("a caption is broken between words, and a word too long has a line of its own", () => {
  assert.deepEqual(diagram.wrapped("Wait to close approval", 13), ["Wait to close", "approval"]);
  assert.deepEqual(diagram.wrapped("A Reconciliation", 5), ["A", "Reconciliation"]);
  assert.deepEqual(diagram.wrapped("Approve", 12), ["Approve"]);
});

void test("what is called what was typed is found before what only mentions it", () => {
  const all = [
    { id: "port", name: "Sales orders", more: "Receive Port for Customer Order" },
    { id: "longer", name: "Customer Order event", more: "Subscription" },
    { id: "process", name: "Customer Order", more: "Work Process" },
    { id: "other", name: "Lot Release", more: "Work Process" },
  ];
  assert.deepEqual(wording.sought(all, " customer ORDER "), ["process", "longer", "port"]);
  assert.deepEqual(wording.sought(all, "order customer"), ["longer", "process", "port"]);
  assert.deepEqual(wording.sought(all, "process"), ["process", "other"]);
  assert.deepEqual(wording.sought(all, "  "), []);
  assert.deepEqual(wording.sought(all, "invoice"), []);
});

void test("a rectangle takes every box it touches, drawn from any corner", () => {
  const parts = [box("a", 0, 0), box("b", 300, 0)];
  const found = geometry.within(parts, { x: 10, y: 10 }, { x: -200, y: -200 });
  assert.deepEqual(found.map((one: { id: string }) => one.id), ["a"]);
  assert.equal(geometry.under(parts, { x: 350, y: 25 }).id, "b");
  assert.equal(geometry.under(parts, { x: 150, y: 0 }), undefined);
});

void test("a drawing never takes more of its window than there is, a fraction of a pixel or none", () => {
  // What VS Code gave the canvas on a screen scaled to 250 %: a page reads it as 507.
  assert.equal(geometry.seenIn(506.52, 0), 506);
  for (const side of [0, 0.4, 474.61, 506.52, 1000]) {
    for (const bar of [0, 15, 16]) assert.ok(geometry.seenIn(side, bar) <= Math.max(0, side - bar));
  }
});

void test("a drawing is fitted and never enlarged, whatever its size or the window's", () => {
  assert.equal(geometry.fitted(2000, 500, { x: 1000, y: 1000 }), 0.5);
  assert.equal(geometry.fitted(100, 100, { x: 1000, y: 1000 }), 1);
  for (const [width, x] of [[0, 0], [100, 0], [Number.NaN, 5]] as const) {
    assert.equal(geometry.fitted(width, width, { x, y: x }), 1);
  }
});

void test("a long name takes two lines and says that it goes on", () => {
  const fits = (said: string) => said.length <= 15;
  assert.deepEqual(geometry.lettered("Billing", fits), ["Billing"]);
  assert.deepEqual(geometry.lettered("Sales orders to", fits), ["Sales orders to"]);
  assert.deepEqual(geometry.lettered("Sales orders to ERP", fits), ["Sales orders to", "ERP"]);
  assert.deepEqual(geometry.lettered("production-ordering", fits), ["production-", "ordering"]);
  const [first, second] = geometry.lettered("x".repeat(400), fits);
  assert.equal(first.length, 15);
  assert.equal(second.length, 15);
  assert.ok(second.endsWith("…"));
});

void test("the button counts what keeps the design from being published, and no more", () => {
  const open = {
    said: "It has no address yet.",
    nodes: [],
    error: false,
    owner: "p",
    called: "Pickup",
    section: ["s"],
    key: ["address"],
    line: 7,
  };
  const wrong = { ...open, said: "'Pickup' names no receive_port", error: true, nodes: ["one"] };
  const led: unknown[] = [];
  const draw = (list: readonly unknown[]) => issues.problems(list, (one: unknown) => led.push(one));

  draw([wrong, open]);
  assert.equal(element("publish").textContent, "1 problem");
  const [head, first, second] = element("issues").children;
  assert.equal(head!.textContent, "1 problem · 1 open");
  assert.equal(first!.textContent, "'Pickup' names no receive_port (one)");
  assert.equal(second!.textContent, "Pickup: It has no address yet.");
  second!.dispatch("click");
  assert.deepEqual(led, [open], "a press leads to it, never to another");

  draw([open]);
  assert.equal(element("publish").textContent, "Publish", "what is open stops nothing");
  draw([]);
  assert.equal(element("issues").children.length, 0);
});

void test("a gesture says only what was done, at the revision the page shows", () => {
  dom.revised(8, true);
  dom.gesture("arrange");
  assert.deepEqual(messages.at(-1), { type: "gesture", gesture: "arrange", version: 8 });
  dom.edit({ add: 1 });
  assert.deepEqual(messages.at(-1), { type: "edit", edit: { design: { add: 1 } }, version: 8 });
});

void test("a check says what it found of one resource at one revision, and no more", async () => {
  const identity = new ElementStub();
  party.identities(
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
  const supplier = new ElementStub();
  party.identities(supplier, "Supplier", identities, section);
  const parts = supplier.children[0]!.children;
  expectMark(parts[3]!, "pending", "Verified later");
  marks.checked({ version: 10, id: 0, status: "mockup", reason: "" });
  expectMark(parts[3]!, "mockup", "Verified with mockup");
  parts[1]!.value = "both";
  parts[1]!.dispatch("change");
  expectMark(parts[3]!, "pending", "Verified later");
});
