import type { Manifest } from "../src/index.ts";

export function fixture(): Manifest {
  return {
    version: 2,
    release: "example",
    geographies: {
      state: { vintage: "us-2024", file: "state.arrow" },
      county: { vintage: "reporting-2024", file: "county.arrow" },
      cd: { vintage: "119", file: "cd.arrow" },
    },
    shapes: {
      national: {
        state: { file: "national.topojson", object: "states" },
        county: { file: "national.topojson", object: "counties" },
        cd: { file: "cd.topojson", object: "cds" },
      },
      detail: {},
    },
    tables: [{
      id: "president-2024-cd",
      revision: "1",
      geography: { level: "cd", vintage: "119" },
      file: "tables/results.arrow",
      columns: {
        id: { kind: "id", description: "District", units: "GEOID" },
        margin: { kind: "fraction", description: "D minus R", units: "share" },
      },
      coverage: "complete",
      source: "fixture",
      sourceVersion: "1",
      license: "synthetic",
    }],
  };
}
