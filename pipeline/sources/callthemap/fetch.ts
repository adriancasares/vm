import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { audit, type Race } from "./index.ts";
import { readBoundaries } from "../boundaries/index.ts";

const cache = resolve(import.meta.dirname, "../../raw/callthemap/2026");
const pins = {
  races: "d91454c6f29c1aba4566fa64c0d9576243656c0b1db4fca7fcefa3264b26c51b",
  counties: "d69c3340ae66d47ede7b0141033a8ddcf2a5917cfe5e257cf0799a85073cb573",
};

async function download(name: keyof typeof pins, columns: string) {
  const url = `https://www.callthemap.com/results/data/2026/${name}.json`;
  const file = join(cache, pins[name] + ".json");
  const cached = existsSync(file);
  let bytes: Buffer;
  if (cached) {
    bytes = readFileSync(file);
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw Error(url + ": HTTP " + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== pins[name]) throw Error(`${url} changed (${digest}). Review before updating pins.`);
  const data = JSON.parse(bytes.toString("utf8"));
  if (data.schema_version !== "ctm-results-open-data-v2" || data.license.name !== "CC BY 4.0" ||
      data.columns.map((c: { name: string }) => c.name).join(" ") !== columns) {
    throw Error("Unexpected schema or license for " + url);
  }
  if (!cached) {
    mkdirSync(cache, { recursive: true });
    writeFileSync(file, bytes, { flag: "wx" });
  }
  return data.rows.filter((row: unknown[]) => ["House", "Senate", "Governor"].includes(String(row[2])));
}

const candidates = await download("races",
  "race_id state office title status outcome reason candidate party votes share_pct total_votes seats called_utc count_updated_utc source source_url source_read_utc page_url");
const places = await download("counties",
  "race_id state office place_kind fips place candidate_a party_a votes_a candidate_b party_b votes_b votes_other total_votes finished count_updated_utc");

// Keep the source party labels and counts so aggregation and reconciliation can run offline.
const races = new Map<string, Race>();
for (const [id, state, office, , status, , , , party, votes, , total, , , , , url] of candidates) {
  const race: Race = races.get(id) ?? { id, state, office, status, url, total, candidates: [], counties: [] };
  if (race.state !== state || race.office !== office || race.total !== total || race.status !== status || race.url !== url) {
    throw Error("Inconsistent race " + id);
  }
  race.candidates.push([party, votes]);
  races.set(id, race);
}
for (const [id, state, office, , fips, , , a, av, , b, bv, other, total, finished] of places) {
  const race = races.get(id);
  if (!race || race.state !== state || race.office !== office) throw Error("Unknown county contest " + id);
  race.counties.push([fips, a, av, b, bv, other, total, finished]);
}
const snapshot = [...races.values()];
const boundaries = readBoundaries(resolve(import.meta.dirname, "../../../apps/components/public/geo/shapes"));
audit(snapshot, boundaries.county.rows);
writeFileSync(new URL("2026.jsonl", import.meta.url), snapshot.map(r => JSON.stringify(r)).join("\n") + "\n");
