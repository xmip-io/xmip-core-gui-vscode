import assert from "node:assert/strict";
import { test } from "node:test";

const web = "../webview/";
const { integrationFlow, integrations, locationReference, reorder } = await import(web + "flow.js");
const node = (id: string, kind: string) => ({ id, kind, name: id });
const source = node("In", "receive-location");
const direct = node("Direct", "subscription");
const start = node("Start", "subscription");
const process = { ...node("Approval", "work-process"), target: true };
const group = { ...node("Dispatch", "send-port-group"), target: true };
const member = node("Billing", "send-port");
const owner = {
  section: ["xmip_applications", "A"],
  routes: {
    application: "A",
    nodes: [source, direct, start, process, group, member],
    edges: [
      { from: "In", kind: "publishes", to: "Direct" },
      { from: "In", kind: "publishes", to: "Start" },
      { from: "Direct", kind: "routes", to: "Dispatch" },
      { from: "Start", kind: "routes", to: "Approval" },
      { from: "Dispatch", kind: "gathers", to: "Billing" },
    ],
  },
};
const port = {
  section: [...owner.section, "send_ports", "Billing"],
  name: "Billing",
  delivery_order: ["Primary", "Backup"],
};
const elsewhere = { ...port, section: ["xmip_applications", "B", "send_ports", "Billing"] };
const flow = integrationFlow(owner, [{ kind: member.kind, entries: [port, elsewhere] }], []);

void test("a direct match fans out only to members in this integration", () => {
  const hops = flow.trace(source, ["Direct", "Start"]);
  assert.equal(hops.length, 1);
  assert.equal(hops[0].end, group);
  assert.deepEqual(flow.members(group), [member]);
  assert.equal(flow.target(member).entry, port);
  assert.deepEqual(flow.target(member).entry.delivery_order, ["Primary", "Backup"]);
});

void test("a Work Process can publish again only when a further branch is selected", () => {
  assert.equal(flow.trace(source, ["Start"]).length, 1);
  const hops = flow.trace(source, ["Start", "Start", "Direct"]);
  assert.equal(hops.length, 3);
  assert.equal(hops[1].end, process);
  assert.equal(hops[2].end, group);
  assert.deepEqual(flow.trace(source, ["unknown"]), []);
  assert.deepEqual(flow.trace(source, []), []);
});

void test("a missing receive port stays unresolved across integrations", () => {
  const entry = { section: [...owner.section, "receive_locations", "In"], name: "In" };
  const views = [{ kind: source.kind, entries: [entry] }];
  const refs = [{ holder: entry.section, key: ["receive_port"], name: "Port" }];
  const draft = integrationFlow(owner, views, refs);
  assert.equal(draft.receivePort(source).name, "Port");
  assert.equal(draft.receivePort(source).link, undefined);
});

void test("rerouting names one Subscription and only accepts a declared local target", () => {
  assert.deepEqual(flow.connect(direct, process), {
    application: {
      application: "A",
      edit: { connect: { subscription: "Direct", target: "Approval" } },
    },
  });
  assert.equal(flow.connect(direct, group), undefined);
  assert.equal(flow.connect(direct, { ...process }), undefined);
  assert.equal(flow.connect(direct, source), undefined);
  assert.equal(flow.connect(source, process), undefined);
});

void test("a Receive Port drop changes only the chosen local Location", () => {
  const location = { section: [...owner.section, "receive_locations", "In"], name: "In" };
  const local = { section: [...owner.section, "receive_ports", "Orders"], name: "Orders" };
  const foreign = { ...local, section: ["xmip_applications", "B", "receive_ports", "Orders"] };
  const scoped = integrationFlow(
    owner,
    [
      { kind: "receive-location", entries: [location] },
      { kind: "receive-port", entries: [local, foreign] },
    ],
    [],
  );
  assert.deepEqual(scoped.ports, [local]);
  assert.deepEqual(scoped.link(source, local), {
    set: { section: location.section, key: ["receive_port"], value: "\"Orders\"" },
  });
  assert.equal(scoped.link(source, foreign), undefined);
});

void test("moving a Location preserves other priorities and leaves the snapshot alone", () => {
  const original = ["A", "B \"quoted\"", "C"];
  const entry = { ...port, delivery_order: original };
  const { set } = reorder(entry, 0, 2);
  assert.deepEqual(set.key, ["send_locations"]);
  assert.deepEqual(set.section, port.section);
  assert.deepEqual(JSON.parse(set.value), [original[1], "C", "A"]);
  assert.equal(original[0], "A");
  assert.equal(reorder(entry, 1, 1), undefined);
  assert.equal(reorder(entry, 1, 3), undefined);
});

void test("only the chosen Send Location reference changes in an explicit order", () => {
  const fields = [{ key: ["send_locations"], value: "[\"Primary\", \"Backup\"]" }];
  const declared = { ...port, fields };
  assert.deepEqual(locationReference(declared, "Backup", "Reserve"), {
    refer: { section: port.section, key: ["send_locations"], index: 1, name: "Reserve" },
  });
  assert.equal(locationReference(declared, "Backup", "Primary"), undefined);
  assert.equal(locationReference(declared, "Missing", "Reserve"), undefined);
});

void test("the first named Send Location replaces the implicit Port name", () => {
  const implicit = { ...port, delivery_order: [port.name], fields: [] };
  assert.deepEqual(locationReference(implicit, port.name, "Orders"), {
    set: { section: port.section, key: ["send_locations"], value: "[\"Orders\"]" },
  });
});

void test("an incomplete integration stays editable without treating a binding as a flow", () => {
  const incomplete = { section: owner.section, problems: ["missing field"] };
  const binding = { section: ["nodes", "Receiver", "applications", "A"] };
  const views = [{ kind: "route", entries: [incomplete, binding] }];
  assert.deepEqual(integrations(views), [incomplete]);
});
