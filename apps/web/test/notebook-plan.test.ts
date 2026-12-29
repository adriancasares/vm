import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { computation } from "../app/notebook/plan";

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

it("resolves legacy pins through the catalog without changing saved files", () => {
  const old = "models/president-2020-county@medsl-v20";
  const ref = "datasets/USPres2020Co@1";
  const source = { entry, files: { ...files, [entry]: files[entry].replace(ref, old) } };
  expect(computation(source)).toEqual(computation({ entry, files }));
  expect(source.files[entry]).toContain(old);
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
  for (const path of ["files/12aBc3456789@2", "files/../secret@1", "files/short@1",
    "files/12aBc3456789@1/counts", "frozen/12aBc3456789@1/counts", "datasets/12aBc3456789@3/bad/path"]) {
    expect(() => plan(path)).toThrow("Unavailable dataset");
  }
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
    d: "datasets/12aBc3456789@3/states",
    e: "datasets/12aBc3456789@3/analysis.counties",
  };
  const source = { entry, files: { [entry]: "+++\n[inputs]\n" +
    Object.entries(inputs).map(([k, v]) => k + " = " + JSON.stringify(v)).join("\n") + "\n+++\n" } };
  expect(computation(source).inputs).toEqual(inputs);
  expect(computation(source).steps.map(s => s.id)).toEqual(Object.keys(inputs));
  expect(computation(source, "b").inputs).toEqual({ b: inputs.b });
});
