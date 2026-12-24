import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Run } from "@models/protocol";
import { computation, freshness, inputRefs } from "../app/notebook/plan";

const dir = "../../examples/notebooks/county-clusters/";
const entry = "clusters.notebook.md";
const files = Object.fromEntries([entry, "cluster.py", "features.sql", "map.tsx"]
  .map(path => [path, readFileSync(dir + path, "utf8")]));

it("plans real county data in dependency order with published dataset pins", () => {
  const source = { entry, files };
  const plan = computation(source);
  expect(plan.steps.map(step => step.id)).toEqual(["features", "clusters", "votes16", "votes20", "votes24"]);
  expect(plan.steps[0].code).toBe(files["features.sql"]);
  expect(plan.inputs.votes20).toBe("datasets/USPres2020Co@1");
  expect(computation(source, "features").steps).toEqual(plan.steps.slice(0, 1));
  expect(computation(source, "clusters")).toEqual({ ...plan, steps: plan.steps.slice(0, 2) });
  expect(() => computation(source, "unknown")).toThrow(/Unknown block/);
});

it("resolves legacy pins and latest through the catalog without changing saved files", () => {
  const old = "models/president-2020-county@medsl-v20";
  const ref = "datasets/USPres2020Co@1";
  const latest = "models/president-2024-county@latest";
  expect(inputRefs({ old, latest, ref })).toEqual([ref, "datasets/USPres2024Co@latest"]);
  const source = { entry, files: { ...files, [entry]: files[entry].replace(ref, old) } };
  expect(computation(source)).toEqual(computation({ entry, files }));
  expect(source.files[entry]).toContain(old);
  const inputs = computation(source).inputs;
  const run: Run = { id: "job", revision: "1", notebookId: "book", status: "completed",
    workerId: "laptop", createdAt: 1, outputs: ["features"], inputs: { ...inputs, votes20: old } };
  const status = Object.fromEntries(Object.values(inputs).map(pin => [pin, pin]));
  expect(freshness(source, run, source, "features", status).label).toBe("Current");
});

it("excludes unrelated unavailable branches and blocks missing sources", () => {
  const broken = { entry, files: { ...files, [entry]: files[entry] + '\n```python id="unknown" src="missing.py"\n```' } };
  expect(() => computation(broken)).toThrow(/Missing source/);
  expect(computation(broken, "features")).toEqual(computation({ entry, files }, "features"));
});

it("accepts file references and rejects other paths or versions", () => {
  const plan = (input: string) => computation({ entry, files: {
    [entry]: '+++\n[inputs]\nrows = "' + input + '"\n+++\n\n```sql id="sample" inputs=["rows"]\nSELECT * FROM rows\n```',
  } });
  expect(plan("files/12aBc3456789@1").inputs).toEqual({ rows: "files/12aBc3456789@1" });
  expect(plan("files/12aBc3456789@latest").inputs).toEqual({ rows: "files/12aBc3456789@1" });
  for (const path of ["files/12aBc3456789@2", "files/../secret@1", "files/short@1"]) {
    expect(() => plan(path)).toThrow("Unavailable dataset");
  }
});

it("leaves raw inputs to the local CLI without treating them as missing hosted datasets", () => {
  const source = { entry, files: { [entry]: '+++\nrun = "local"\n+++\n\n' +
    '```input id="source" ref="raw/votes.csv"\n```\n\n' +
    '```python id="rows" inputs=["source"]\noutput(1)\n```' } };
  expect(freshness(source, undefined, undefined, "rows", {})).toEqual({ label: "Uncomputed" });
  expect(() => computation(source, "rows")).toThrow("Unavailable dataset raw/votes.csv");
});

it("materializes a directly bound dataset once for two views", () => {
  const source = { entry, files: {
    [entry]: '+++\n[inputs]\nrows = "files/12aBc3456789@1"\n+++\n\n' +
      ['one', 'two'].map(id => '```tsx id="' + id + '" inputs=["rows"]\nexport default () => null\n```').join("\n\n"),
  } };
  const plan = computation(source);
  expect(plan.steps).toEqual([{ id: "rows", language: "python", code: 'output(inputs["source_table"])',
    inputs: { source_table: "rows" }, outputs: [] }]);
  expect(computation(source, "two")).toEqual(plan);
});

it("plans single inputs and freezes every alias when running the whole document", () => {
  const inputs = {
    a: "datasets/12aBc3456789@3",
    b: "datasets/12aBc3456789@latest",
    c: "frozen/12aBc3456789@1",
  };
  const source = { entry, files: { [entry]: "+++\n[inputs]\n" +
    Object.entries(inputs).map(([k, v]) => k + " = " + JSON.stringify(v)).join("\n") + "\n+++\n" } };
  expect(computation(source).inputs).toEqual(inputs);
  expect(computation(source).steps.map(s => s.id)).toEqual(Object.keys(inputs));
  expect(computation(source, "b").inputs).toEqual({ b: inputs.b });
  expect(inputRefs(inputs)).toEqual(Object.values(inputs));
});

it("checks only the target's resolved version and blocks a withdrawn dataset", () => {
  const ref = "datasets/12aBc3456789@latest";
  const source = { entry, files: { [entry]: '+++\n[inputs]\nrows = "' + ref + '"\n+++\n\n' +
    '```sql id="sample" inputs=["rows"]\nSELECT * FROM rows\n```' } };
  const pinned = "datasets/12aBc3456789@3";
  const run: Run = { id: "job", revision: "1", notebookId: "book", status: "completed",
    workerId: "laptop", createdAt: 1, outputs: ["sample"], inputs: { rows: pinned } };
  const status = (value: string | null) => freshness(source, run, source, "sample", { [ref]: value }).label;
  expect(status(pinned)).toBe("Current");
  expect(status("datasets/12aBc3456789@4")).toBe("Stale");
  expect(status(null)).toBe("Blocked");
  for (const version of ["0", "1.5", "latest/../2", "-3", "01", "9999999999"]) {
    expect(() => computation({ entry, files: { [entry]: source.files[entry].replace("latest", version) } }))
      .toThrow("Unavailable dataset");
  }
});

it("omits consumed tables at a boundary while protecting leaves, views and later direct readers", () => {
  const source = { entry, files: { [entry]: [
    'input id="votes" ref="models/president-2024-county@medsl-v20"',
    'python id="parts" inputs=["votes"] outputs=["a","b","c","d"]',
    'tsx id="view" inputs=["parts.c"]',
    'sql id="above" inputs=["parts.a","parts.b","parts.c"]',
    'clear id="first"',
    'sql id="below" inputs=["parts.b","above"]',
  ].map(info => "```" + info + "\n" + (/^(input|clear)/.test(info) ? "" : "code\n") + "```").join("\n\n") } };
  expect(computation(source).omit).toEqual(["votes", "parts.a"]);
  expect(computation(source, "parts").omit).toBeUndefined();
  expect(computation(source, "below").omit).toEqual(["parts.a"]);
  source.files[entry] += '\n\n```clear id="second"\n```';
  expect(computation(source).omit).toEqual(["votes", "parts.a", "parts.b", "above"]);
});
