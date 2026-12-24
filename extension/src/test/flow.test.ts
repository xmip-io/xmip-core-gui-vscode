import assert from "node:assert/strict";
import { test } from "node:test";

const web = "../webview/";
const { integrationFlow } = await import(web + "flow.js");
const node = (id: string, kind: string) => ({ id, kind, name: id });
const source = node("In", "receive-location");
const direct = node("Direct", "subscription");
const start = node("Start", "subscription");
const process = node("Approval", "work-process");
const group = node("Dispatch", "send-port-group");
const member = node("Billing", "send-port");
const owner = {
  section: ["xmip_applications", "A"],
  routes: {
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
const port = { section: [...owner.section, "send_ports", "Billing"], name: "Billing",
  delivery_order: ["Primary", "Backup"] };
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
