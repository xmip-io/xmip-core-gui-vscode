import assert from "node:assert/strict";
import { test } from "node:test";

const web = "../webview/";
const { relationships } = await import(web + "relationships.js");

void test("only resolved paths join cards across like-named integrations", () => {
  const section = (owner: string) => ["xmip_applications", owner, "receive_ports", "Orders"];
  const first = { section: section("North") };
  const second = { section: section("South") };
  const source = { section: ["xmip_applications", "North", "receive_locations", "In"] };
  const views = [{ entries: [first, second, source] }];
  const link = {
    holder: source.section,
    target: first.section,
    name: "Orders",
    key: ["receive_port"],
  };
  const graph = relationships(views, [link, link, { ...link, name: undefined }]);
  assert.equal(graph.get(source).uses.length, 1);
  assert.equal(graph.get(first).usedBy[0].link.entry, source);
  assert.equal(graph.get(second).usedBy.length, 0);
  const missing = relationships(views, [{ ...link, target: undefined }]);
  assert.equal(missing.get(source).uses[0].deferred, true);
  assert.equal(missing.get(source).uses[0].link, undefined);
  assert.equal(missing.get(first).usedBy.length, 0);
  assert.equal(relationships(views, []).get(first).usedBy.length, 0);
});

void test("subscriptions lead back to their own route and send order stays intact", () => {
  const owner = { section: ["xmip_applications", "Orders"] };
  const port = { section: [...owner.section, "send_ports", "Out"], delivery_order: ["B", "A"] };
  const sub = {
    holder: [...owner.section, "subscriptions", "Invoice"],
    target: port.section,
    name: "Out",
    key: ["destination", "send-port"],
  };
  const graph = relationships([{ entries: [owner, port] }], [sub]);
  const links = graph.get(port);
  assert.equal(links.usedBy[0].name, "Invoice");
  assert.equal(links.usedBy[0].link.entry, owner);
  assert.deepEqual(links.uses.map((item: { name: string }) => item.name), ["B", "A"]);
});
