import { expect, it, vi } from "vitest";
import { httpSource, memorySource, readManifest } from "../src/index.ts";
import { fixture } from "./fixture.ts";

it("loads a release from an injected fetch and reports status failures", async () => {
  const manifest = fixture();
  const fetch = vi.fn(async () => new Response(JSON.stringify(manifest)));
  await expect(readManifest(httpSource("/data", fetch))).resolves.toEqual(manifest);
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/data/manifest.json");
  const missing = httpSource("/data/", async () => new Response(null, { status: 404 }));
  await expect(readManifest(missing)).rejects.toThrow("/data/manifest.json: 404");
});

it("reads in memory without fetching, and rejects missing files", async () => {
  const manifest = fixture();
  const source = memorySource({ "manifest.json": JSON.stringify(manifest) });
  await expect(readManifest(source)).resolves.toEqual(manifest);
  await expect(source.read("toString")).rejects.toThrow("Missing file");
});

it("rejects incompatible snapshots before reading data", async () => {
  const manifest = fixture();
  const read = () => readManifest(memorySource({ "manifest.json": JSON.stringify(manifest) }));
  manifest.geographies.cd.vintage = "120";
  await expect(read()).rejects.toThrow("vintage mismatch");
  manifest.geographies.cd.vintage = "119";
  manifest.geographies.cd.drawing = " ";
  await expect(read()).rejects.toThrow("cd drawing");
  manifest.geographies.cd.drawing = "census-500k";
  await expect(read()).resolves.toMatchObject({ geographies: { cd: { drawing: "census-500k" } } });
  delete manifest.geographies.cd.drawing;
  manifest.shapes.detail.water = { file: "../water/{state}.topojson", object: "water" };
  await expect(read()).rejects.toThrow("release-relative");
  manifest.shapes.detail.water = { file: "objects/w/{state}.topojson", object: "" };
  await expect(read()).rejects.toThrow("water shape object");
  manifest.shapes.detail.water.object = "water";
  await expect(read()).resolves.toMatchObject({ shapes: { detail: { water: { object: "water" } } } });
  delete manifest.shapes.detail.water;
  manifest.shapes.metros = { index: "../index.json", file: "objects/m/{metro}.json" };
  await expect(read()).rejects.toThrow("release-relative");
  manifest.shapes.metros = { index: "objects/i.json", file: "objects/m/one.json" };
  await expect(read()).rejects.toThrow("metro file pattern");
  manifest.shapes.metros.file = "objects/m/{metro}.json";
  await expect(read()).resolves.toMatchObject({ shapes: { metros: { index: "objects/i.json" } } });
  delete manifest.shapes.metros;
  manifest.tables.push(manifest.tables[0]);
  await expect(read()).rejects.toThrow("duplicate table");
  manifest.tables.pop();
  manifest.tables[0].file = "../other.arrow";
  await expect(read()).rejects.toThrow("release-relative");
  await expect(readManifest(memorySource({ "manifest.json": '{"version":1}' }))).rejects.toThrow("version 2");
});
