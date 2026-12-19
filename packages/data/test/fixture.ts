import { tableFromArrays, tableToIPC } from "@uwdata/flechette";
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


export function arrow(columns: Record<string, (string | number | null)[]>) {
  return tableToIPC(tableFromArrays(columns), { format: "file" })!;
}

export function files(manifest = fixture()) {
  return {
    "manifest.json": JSON.stringify(manifest),
    "state.arrow": arrow({ id: ["01", "02"], name: ["Alabama", "Alaska"], abbr: ["AL", "AK"] }),
    "cd.arrow": arrow({ id: ["0101", "0200", "0102"], name: ["One", "At-large", "Two"], parent: ["01", "02", "01"] }),
    "tables/results.arrow": arrow({ id: ["0102", "0101", "0200"], margin: [-0.1, 0.2, 0] }),
  };
}
