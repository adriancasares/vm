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
