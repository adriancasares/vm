import { bundled } from "../app/server/catalog";
import tables from "virtual:public-tables";
import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readArrowTable } from "@models/data";
import { expect, it } from "vitest";
import { computation } from "../app/notebook/plan";
import { parseTable } from "../app/lib/table";

const root = "../../";
function run(plan: ReturnType<typeof computation>, data: Record<string, unknown>) {
  const output = execFileSync("uv", ["run", "--python", "3.12", "--with-requirements",
    "workers/local/requirements.txt", "workers/local/compute.py"], {
    cwd: root, input: JSON.stringify({ ...plan, data }), maxBuffer: 36 * 1024 ** 2,
  });
  const results = JSON.parse(output.toString()) as Record<string, string>;
  const bytes = Object.values(results).reduce((n, s) => n + Buffer.byteLength(s, "base64"), 0);
  expect(bytes).toBeLessThanOrEqual(25 * 1024 ** 2);
  return (name: string) => readArrowTable(Buffer.from(results[name], "base64"));
}

for (const [name, path] of Object.entries({
  archive: "archive.csv", minnesota: "minnesota/minnesota.csv", general: "elections/general-elections-2016-2026.csv",
})) {
  const entry = name + ".notebook.md";
  const files = { [entry]: readFileSync(root + "datasets/local/" + entry, "utf8") };
  it("plans the private " + name + " notebook with one replaceable file", () => {
    expect(computation({ entry, files }).inputs).toEqual({ extract: "files/LocalExtract@1" });
  });

  it.skipIf(!process.env.CHECK_LOCAL_DATA)("runs the " + name + " extract on the worker", () => {
    const csv = readFileSync(root + "pipeline/dist/" + path);
    expect(csv.length).toBeLessThan(10 * 1024 ** 2);
    const input = parseTable(path, new Uint8Array(csv).buffer, 1);
    const table = run(computation({ entry, files }), { extract: { format: "csv", data: csv.toString("base64") } });
    const rows = table("returns").rows;
    if (name === "archive") {
      expect(table("exceptions").rows).toMatchObject([{ year: 2020, id: "35021", other: -3 }]);
      expect(rows.length).toBe(input.total - 1);
      expect(rows.every(r => Number(r.other) >= 0)).toBe(true);
    } else if (name === "general") {
      expect(rows.length).toBe(input.total);
      expect(table("coverage").rows.reduce((sum, r) => sum + Number(r.contests), 0)).toBe(2978);
      expect(rows.find(r => r.kind === "unopposed")?.total).toBeNull();
    } else {
      expect(new Set(rows.map(r => r.contest)).size).toBe(59);
      expect(rows.length).toBe(input.total);
    }
  }, 30_000);
}

it("pins every public input and result to a dataset with a runnable source", () => {
  const published = new Set<string>();
  for (const { snapshot, datasets } of bundled.values()) {
    for (const [name, key] of Object.entries(snapshot.tables)) {
      const dataset = bundled.get(datasets[name].id)!;
      expect(dataset.publication.version).toBe(datasets[name].version);
      expect(dataset.snapshot.tables[dataset.snapshot.primary!]).toBe(key);
    }
    published.add(snapshot.primary!);
    const plan = computation(snapshot.source);
    for (const ref of Object.values(plan.inputs)) expect(bundled.has(ref.split("/")[1].split("@")[0])).toBe(true);
    expect(snapshot.tables[snapshot.primary!]).toBe("releases/models/" + tables[snapshot.primary!].hash);
  }
  expect(published).toEqual(new Set(Object.keys(tables)));
});

it.skipIf(!process.env.CHECK_PUBLIC_DATA)("reproduces every published row from the frozen notebook inputs", () => {
  const checked = new Set<string>();
  const bytes = (name: string) => gunzipSync(Buffer.from(tables[name].bytes, "base64"));
  for (const { snapshot } of bundled.values()) {
    if (checked.has(snapshot.source.entry)) continue;
    checked.add(snapshot.source.entry);
    const plan = computation(snapshot.source);
    const inputs = Object.fromEntries(Object.entries(plan.inputs).map(([alias, ref]) => {
      const primary = bundled.get(ref.split("/")[1].split("@")[0])!.snapshot.primary!;
      return [alias, bytes(primary).toString("base64")];
    }));
    const table = run(plan, inputs);
    for (const name of Object.keys(snapshot.tables)) {
      const expected = inputs[name] ? Buffer.from(inputs[name], "base64") : bytes(name);
      expect(table(name)).toEqual(readArrowTable(expected));
    }
  }
}, 30_000);
