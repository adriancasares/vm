import { expect, it, vi } from "vitest";
import { bridge } from "../src/bridge.ts";

function setup() {
  const send = vi.fn();
  const session = bridge({
    v: 1, type: "preview", requestId: 2, draft: { files: {}, entry: "" }, values: { swing: 2 }, mode: "light",
  }, send);
  return { send, ...session };
}

it("emits a mounted schema and unregisters conditional controls", async () => {
  const { send, host, mounted } = setup();
  const schema = { name: "swing", kind: "number", default: 0, min: -5, max: 5, step: 1 } as const;
  const remove = host.register(schema);
  expect(send).not.toHaveBeenCalled();
  mounted();
  expect(send).toHaveBeenCalledWith({ v: 1, requestId: 2, type: "ready", paramsSchema: [schema] });
  remove();
  await Promise.resolve();
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ paramsSchema: [] }));
});

it("ignores stale messages and does not echo host changes", () => {
  const { send, host, receive } = setup();
  const notify = vi.fn();
  const off = host.subscribe("swing", notify);
  const patch = { v: 1, type: "params", requestId: 1, values: { swing: 3 } } as const;
  receive(patch);
  expect(host.get("swing")).toBe(2);
  receive({ ...patch, requestId: 2 });
  expect(host.get("swing")).toBe(3);
  expect(send).not.toHaveBeenCalled();
  off();
  host.set("swing", 1);
  expect(send).toHaveBeenCalledWith({ v: 1, requestId: 2, type: "paramChange", name: "swing", value: 1 });
  expect(notify).toHaveBeenCalledTimes(1);
});

it("keeps quotes separate from controls and ignores stale frames", () => {
  const { host, receive, send } = setup();
  const notify = vi.fn();
  const off = host.subscribeMarket!(notify);
  const snapshot = { status: "live", bid: 0.3, ask: 0.5, midpoint: 0.4, checkedAt: 1234 } as const;
  const update = { v: 1, type: "market", name: "swing", requestId: 1, snapshot } as const;
  receive(update);
  expect(host.market!("swing")).toBeUndefined();
  receive({ ...update, requestId: 2 });
  expect(host.market!("swing")).toEqual(snapshot);
  expect(host.market!("other")).toBeUndefined();
  expect(host.get("swing")).toBe(2);
  expect(send).not.toHaveBeenCalled();
  off();
  receive({ ...update, requestId: 2 });
  expect(notify).toHaveBeenCalledTimes(1);
});

it("only exposes the table bound to this preview and never echoes it to the host", () => {
  const send = vi.fn();
  const localTable = { rows: [{ id: "001" }], total: 1 };
  const session = bridge({
    v: 1, type: "preview", requestId: 7, draft: { files: {}, entry: "" }, values: {}, mode: "light", localTable,
  }, send);
  expect(session.host.localTable).toEqual(localTable);
  session.mounted();
  expect(send).toHaveBeenCalledWith({ v: 1, type: "ready", requestId: 7, paramsSchema: [] });
  expect(setup().host.localTable).toBeUndefined();
});
