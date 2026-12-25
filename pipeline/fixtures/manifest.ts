import type { Manifest } from "@models/data";

// Contract example, not a published release. Only the TopoJSON paths exist on disk.
export const fixture = {
  version: 2,
  release: "example-1",
  geographies: {
    state: { vintage: "us-2024", file: "geo/state.arrow" },
    county: { vintage: "reporting-2024", file: "geo/county.arrow" },
    cd: { vintage: "congress-119", drawing: "census-500k-2024", file: "geo/cd.arrow" },
  },
  shapes: {
    national: {
      state: { file: "geo/shapes/national.topojson", object: "states" },
      county: { file: "geo/shapes/national.topojson", object: "counties" },
      cd: { file: "geo/shapes/cd.topojson", object: "cds" },
    },
    detail: {
      county: { file: "geo/shapes/state/{state}.topojson", object: "counties" },
      cd: { file: "geo/shapes/state/{state}.topojson", object: "cds" },
      water: { file: "geo/water/state/{state}.topojson", object: "water" },
    },
    metros: { index: "geo/metros/index.json", file: "geo/metros/{metro}.json" },
  },
  tables: [{
    id: "president-2024-county",
    revision: "1",
    geography: { level: "county", vintage: "reporting-2024" },
    file: "results/president-2024-county.arrow",
    columns: {
      id: { kind: "id", description: "Reporting unit", units: "identifier" },
      margin: { kind: "fraction", description: "(Democratic − Republican) / total votes", units: "share" },
    },
    coverage: "complete",
    source: "apps/components/src/fixtures/president-2024-county.json",
    sourceVersion: "dfc7e51",
    license: "Unverified fixture, for local testing only",
  }],
} satisfies Manifest;
