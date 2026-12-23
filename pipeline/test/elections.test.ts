import { csvRow } from "../publish/csv.ts";
import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { cache } from "../sources/backfill/index.ts";
import { electionFile, historicalUnit } from "../publish/elections.ts";

it("preserves strings, missing counts and historical reporting units", () => {
  expect(csvRow(["01001", 'Smith, "Pat"', null, 0])).toBe('01001,"Smith, ""Pat""",,0');
  expect(historicalUnit("AK-DISTRICT-1")).toEqual(historicalUnit("HD01"));
  expect(historicalUnit("HD01")[0]).not.toBe("02-HD01");
  expect(historicalUnit("09013")).toEqual(["09013", "Tolland County"]);
});

it.skipIf(!existsSync(cache))("exports both local inventories in one private dataset under the upload limit", async () => {
  const { csv, provenance } = await electionFile();
  expect(Object.keys(provenance)).toHaveLength(2978);
  expect(Buffer.byteLength(csv)).toBeLessThan(10 * 1024 * 1024);
  expect(csv.match(/,mapped,/g)).toHaveLength(57204);
  expect(csv.match(/,historical,/g)).toHaveLength(482);
  expect(csv).toContain("house-2026-fl-10,house,2026,FL,10,12095,Orange County,unopposed,,,,,unopposed,,Maxwell Frost");
  expect(csv).toContain("senate-2018-mn-special,senate,2018,MN,special,");
  expect(csv).toContain("senate-2026-oh-special,senate,2026,OH,special,");
  expect(csv).toContain("president-2016,president,2016,AK,,02-old-HD01,");
  expect(csv).toContain("house-2016-nh-02,house,2016,NH,02,");
  expect(csv).toContain(",differs,284,");
  expect(csv).toContain(",unassigned,,,,529,");
});
