import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Level } from "@models/data";
import type { Row } from "../contract.ts";
import { APPORTIONMENTS, STATES } from "./states.ts";

export interface Boundaries {
  vintage: string;
  /** Set a new value when redrawing the same plan's shapes. See checkHistory. */
  drawing?: string;
  rows: Row[];
  object: string;
  national: Uint8Array;
  detail?: Record<string, Uint8Array>;
}

interface Feature {
  id: string;
  properties: { state: string; name?: string };
}

const patterns = { state: /^\d{2}$/, county: /^(\d{5}|02-HD\d{2})$/, cd: /^\d{4}$/ };

function features(bytes: Uint8Array, object: string, level: Level): Feature[] {
  const topology = JSON.parse(new TextDecoder().decode(bytes));
  const items: Feature[] = topology.objects?.[object]?.geometries;
  if (topology.type !== "Topology" || !Array.isArray(items) || !items.length) {
    throw new Error(`Missing TopoJSON object ${object}`);
  }
  const seen = new Set<string>();
  for (const { id, properties } of items) {
    if (typeof id !== "string" || !patterns[level].test(id) || seen.has(id)) {
      throw new Error(`Invalid or duplicate ${level} shape id: ${id}`);
    }
    if (properties.state !== id.slice(0, 2) || !STATES.some(s => s.fips === properties.state)) {
      throw new Error(`Invalid parent state for ${id}`);
    }
    seen.add(id);
  }
  return items;
}

/** Rivers, bays and lakes drawn over the map; not a geography, so no ids or vintage. */
export interface Water {
  national: Uint8Array;
  detail: Record<string, Uint8Array>;
}

export type BoundarySet = Record<Level, Boundaries> & { water?: Water };

/** Water files beside the shapes, in `../water`, built by sources/census-water. */
function readWater(dir: string, states: string[]): Water | undefined {
  const root = join(dir, "..", "water");
  if (!existsSync(join(root, "national.topojson"))) return undefined;
  const detail: Record<string, Uint8Array> = {};
  for (const id of states) detail[id] = readFileSync(join(root, "state", id + ".topojson"));
  return { national: readFileSync(join(root, "national.topojson")), detail };
}

/** Preserve national shape order for geography arrays. Detail files may have a different order. */
export function readBoundaries(dir: string): BoundarySet {
  const national = readFileSync(join(dir, "national.topojson"));
  const districts = readFileSync(join(dir, "cd.topojson"));
  const states = features(national, "states", "state");
  const counties = features(national, "counties", "county");
  const cds = features(districts, "cds", "cd");
  if (states.length !== STATES.length) throw new Error("Incomplete state coverage");
  for (const year of APPORTIONMENTS) {
    if (STATES.reduce((sum, s) => sum + s.ev[year], 0) !== 538) throw new Error(`Invalid apportionment ${year}`);
  }

  const detail: Record<string, Uint8Array> = {};
  for (const { id } of states) {
    detail[id] = readFileSync(join(dir, "state", id + ".topojson"));
    // Each state file holds counties and districts in one topology.
    for (const [object, level, all] of [["counties", "county", counties], ["cds", "cd", cds]] as const) {
      const units = features(detail[id], object, level);
      const expected = new Set(all.filter(c => c.properties.state === id).map(c => c.id));
      if (units.length !== expected.size || units.some(unit => !expected.has(unit.id))) {
        throw new Error(`${level} detail mismatch for state ${id}`);
      }
    }
  }

  const stateRows = states.map(({ id }) => {
    const { name, abbr, ev } = STATES.find(s => s.fips === id)!;
    return { id, name, abbr, ev_2000: ev[2000], ev_2010: ev[2010], ev_2020: ev[2020] };
  });
  const unit = ({ id, properties }: Feature) => ({ id, name: properties.name ?? id, parent: properties.state });
  // Shapes from sources/census-shapes: same units, one shared shoreline.
  const drawing = "census-500k-2024";
  return {
    state: { vintage: "us-2024", drawing, object: "states", national, rows: stateRows },
    county: { vintage: "reporting-2024", drawing, object: "counties", national, detail, rows: counties.map(unit) },
    cd: { vintage: "congress-119", drawing, object: "cds", national: districts, detail, rows: cds.map(unit) },
    water: readWater(dir, states.map(s => s.id)),
  };
}
