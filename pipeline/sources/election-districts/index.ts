import { STATES } from "../boundaries/states.ts";

export const cycles = [2016, 2018, 2020, 2022, 2024, 2026];
// Changes from the previous election, per the Census Redistricting Data
// Program. Treat every seat in a redrawn state as potentially changed.
export const changes: Record<number, string[]> = {
  2018: ["08", "27", "42"],
  2020: ["37"],
  2024: ["01", "13", "22", "36", "37"],
  2026: ["01", "06", "12", "22", "37", "39", "47", "48", "49"],
};

// The common key represents a one-to-one, weight-one match only within
// the same plan. A shared district number alone is insufficient.
export function districtPlan(year: number) {
  const plan: Record<string, string> = {};
  for (const { fips, ev } of STATES) {
    if (fips === "11") continue;
    const seats = ev[year >= 2022 ? 2020 : 2010] - 2;
    let start = 2016;
    for (const cycle of cycles) {
      if (cycle > year) break;
      const reapportioned = cycle === 2022 && (seats > 1 || ev[2010] !== ev[2020]);
      if (reapportioned || changes[cycle]?.includes(fips)) start = cycle;
    }
    for (let i = 1; i <= seats; i++) {
      const id = fips + (seats === 1 ? "00" : String(i).padStart(2, "0"));
      plan[id] = start + "-" + id;
    }
  }
  return plan;
}

export function validatePlan(year: number, shapes: { id: string; properties: { state: string }; arcs: unknown[] }[]) {
  const plan = districtPlan(year);
  const pending = new Set(Object.keys(plan));
  for (const { id, properties, arcs } of shapes) {
    if (id === "1198") continue; // DC delegate is outside the voting House roster.
    if (!pending.delete(id) || properties.state !== id.slice(0, 2) || !arcs?.length) {
      throw Error(year + " unexpected or invalid district " + id);
    }
  }
  if (pending.size) throw Error(year + " missing districts " + [...pending].join(", "));
  return plan;
}
