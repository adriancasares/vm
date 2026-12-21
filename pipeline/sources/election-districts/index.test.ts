import { expect, it } from "vitest";
import { cycles, districtPlan, validatePlan } from "./index.ts";

it("only carries district IDs across unchanged state plans", () => {
  const [a, b, c, d, e, f] = cycles.map(districtPlan);
  for (const year of cycles) expect(Object.keys(districtPlan(year))).toHaveLength(435);
  expect(a["4201"]).not.toBe(b["4201"]);
  expect(b["3701"]).not.toBe(c["3701"]);
  expect(c["2701"]).not.toBe(d["2701"]);
  expect(c["3000"]).toBeDefined();
  expect(d["3000"]).toBeUndefined();
  expect(d["3002"]).toBeDefined();
  expect(d["3601"]).not.toBe(e["3601"]);
  expect(e["4801"]).not.toBe(f["4801"]);
  expect(e["2901"]).toBe(f["2901"]);
  expect(a["0200"]).toBe(f["0200"]);
  expect(f["1198"]).toBeUndefined();
});

it("checks every shape against the election's apportionment", () => {
  const plan = districtPlan(2024);
  const shapes = Object.keys(plan).map(id => ({ id, properties: { state: id.slice(0, 2) }, arcs: [[0]] }));
  expect(validatePlan(2024, shapes)).toEqual(plan);
  expect(() => validatePlan(2024, shapes.slice(1))).toThrow(/missing/);
  expect(() => validatePlan(2024, [...shapes, shapes[0]])).toThrow(/invalid/);
  expect(() => validatePlan(2020, shapes)).toThrow(/unexpected/);
});
