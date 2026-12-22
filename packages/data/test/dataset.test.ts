import { expect, it, vi } from "vitest";
import { Dataset, memorySource } from "../src/index.ts";
import { arrow, files, fixture } from "./fixture.ts";

it("lazily joins Arrow rows to geography order, shares requests and preserves zero", async () => {
  const read = vi.fn(memorySource(files()).read);
  const ds = await Dataset.open({ read });
  expect(read).toHaveBeenCalledTimes(1);
  const [table, same] = await Promise.all([ds.table("president-2024", "cd"), ds.table("president-2024-cd")]);
  expect(table).toBe(same);
  expect(read).toHaveBeenCalledTimes(4);
  expect(await ds.geography("state")).toBe(table.geography.parent);
  expect(table.geography.parent?.attrs.abbr).toEqual(["AL", "AK"]);
  expect(table.geography.parentIndex).toEqual(Int32Array.of(0, 1, 0));
  expect(table.strings("id")).toEqual(["0101", "0200", "0102"]);
  expect(table.col("margin")).toEqual(Float64Array.of(0.2, 0, -0.1));
  expect(table.byId("margin")).toEqual({ "0101": 0.2, "0200": 0, "0102": -0.1 });
  await expect(ds.table("president-2024-cd", "county")).rejects.toThrow("No table");
});

it("distinguishes partial coverage and a null cell", async () => {
  const manifest = fixture();
  manifest.tables[0].coverage = "partial";
  const source = files(manifest);
  source["tables/results.arrow"] = arrow({ id: ["0101", "0102"], margin: [0.3, null] });
  const ds = await Dataset.open(memorySource(source));
  const table = await ds.table("president-2024-cd");
  expect(table.present).toEqual(Uint8Array.of(1, 0, 1));
  expect(table.col("margin")).toEqual(Float64Array.of(0.3, NaN, NaN));
  expect(table.byId("margin")).toEqual({ "0101": 0.3 });
});

it("retries a failed read", async () => {
  const source = files();
  const ds = await Dataset.open(memorySource({ ...source, "cd.arrow": arrow({ id: ["0101"], name: ["One"], parent: ["02"] }) }));
  await expect(ds.geography("cd")).rejects.toThrow("invalid parent");
  const read = vi.fn(memorySource(source).read);
  const next = await Dataset.open({ read });
  read.mockRejectedValueOnce(new Error("timeout"));
  await expect(next.geography("state")).rejects.toThrow("timeout");
  expect((await next.geography("state")).ids).toEqual(["01", "02"]);
});

it.each([
  [["0101", "0101"], "duplicate id"],
  [["9900"], "unknown id"],
  [["0101"], "incomplete coverage"],
  [[101], "nonempty string"],
] as const)("rejects malformed rows %j", async (id, message) => {
  const source = files();
  source["tables/results.arrow"] = arrow({ id: [...id], margin: id.map(() => 0) });
  const ds = await Dataset.open(memorySource(source));
  await expect(ds.table("president-2024-cd")).rejects.toThrow(message);
});

it("loads an immutable manifest and never falls back to latest when pinned", async () => {
  const pinned = fixture();
  pinned.release = "a".repeat(64);
  const read = vi.fn(memorySource({
    ...files(),
    [`manifest-${pinned.release}.json`]: JSON.stringify(pinned),
    [`manifest-${"b".repeat(64)}.json`]: JSON.stringify(pinned),
  }).read);
  const ds = await Dataset.open({ read }, pinned.release);
  expect(ds.manifest).toEqual(pinned);
  expect((await ds.table("president-2024-cd")).byId("margin")["0101"]).toBe(0.2);
  await expect(Dataset.open({ read }, "b".repeat(64))).rejects.toThrow("release pin mismatch");
  await expect(Dataset.open({ read }, "c".repeat(64))).rejects.toThrow("Missing file");
  expect(read).not.toHaveBeenCalledWith("manifest.json");
  read.mockClear();
  await expect(Dataset.open({ read }, "../private")).rejects.toThrow("release pin");
  expect(read).not.toHaveBeenCalled();
});
