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
