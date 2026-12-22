import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { computation } from "../app/notebook/plan";

const dir = "../../examples/notebooks/county-clusters/";
const entry = "clusters.notebook.md";
const files = Object.fromEntries([entry, "cluster.py", "features.sql", "map.tsx"]
  .map(path => [path, readFileSync(dir + path, "utf8")]));

it("plans real county data in dependency order, excluding TSX and pinning inputs", () => {
  const source = { entry, files: { ...files, [entry]: files[entry].replaceAll("medsl-v20", "latest") } };
  const plan = computation(source);
  expect(plan.steps.map(step => step.id)).toEqual(["features", "clusters"]);
  expect(plan.steps[0].code).toBe(files["features.sql"]);
  expect(plan.inputs.votes20).toBe("models/president-2020-county@medsl-v20");
  expect(computation(source, "features").steps).toEqual(plan.steps.slice(0, 1));
  expect(computation(source, "clusters")).toEqual(plan);
  expect(() => computation(source, "unknown")).toThrow(/Unknown block/);
});

it("excludes unrelated unavailable branches and blocks missing sources", () => {
  const broken = { entry, files: { ...files, [entry]: files[entry] + '\n```python id="unknown" src="missing.py"\n```' } };
  expect(() => computation(broken)).toThrow(/Missing source/);
  expect(computation(broken, "features")).toEqual(computation({ entry, files }, "features"));
});
