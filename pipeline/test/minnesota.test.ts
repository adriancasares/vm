import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Dataset } from "@models/data";
import { expect, it } from "vitest";
import { writeRelease } from "../publish/release.ts";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { countyTables } from "../sources/medsl/index.ts";
import { cache, readInputs } from "../sources/minnesota/files.ts";
import { minnesotaTables } from "../sources/minnesota/index.ts";

const geography = [{ id: "27053", parent: "27", name: "Hennepin County" }];

// Fictional one-county returns using the Secretary of State's 16-field layout.
function contest(code: string, label: string, district: string, dem: number, rep: number) {
  const prefix = `MN;;;${code};${label};${district}`;
  return [
    `${prefix};0401;Candidate A;;;DFL;1;1;${dem};0;${dem + rep}`,
    `${prefix};0302;Candidate B;;;R;1;1;${rep};0;${dem + rep}`,
    `${prefix};9901;Write-in;;;WI;1;1;0;0;${dem + rep}`,
  ];
}
const house = [
  ...contest("0106", "U.S. Representative District 3", "3", 20, 10),
  ...contest("0108", "U.S. Representative District 5", "5", 45, 55),
];
const senate = [
  ...contest("0102", "U.S. Senator", "", 42, 58),
  ...contest("0103", "U.S. Senator Special Election", "", 52, 48),
];
const detail = [...house, ...senate].map(line => line.replace("MN;;", "MN;27;"));
function build(rows: string[]) {
  return minnesotaTables("20181106", new Map([
    ["Cntytbl.txt", Buffer.from("27;Hennepin;2")],
    ["allracesbycounty.txt", Buffer.from("\uFEFF" + rows.join("\r\n"))],
    ["ushouse.txt", Buffer.from(house.join("\n"))],
    ["ussenate.txt", Buffer.from(senate.join("\n"))],
  ]), geography);
}

it("keeps district portions and simultaneous Senate contests separate through the SDK", async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), "models-mn-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
  await writeRelease(dir, boundaries, build([...detail].reverse()));
  const ds = await Dataset.open({ read: async file => readFileSync(join(dir, file)) });
  for (const [family, dem] of [
    ["house-2018-mn-03", 20], ["house-2018-mn-05", 45],
    ["senate-2018-mn", 42], ["senate-2018-mn-special", 52],
  ] as const) {
    const table = await ds.table(family, "county");
    expect(table.byId("dem")).toEqual({ "27053": dem });
    expect(table.info.coverage).toBe("partial");
    expect(table.info.license).toContain("Local use only");
  }
});

it("rejects missing, duplicate, malformed and misallocated votes", () => {
  expect(() => build(detail.slice(0, -1))).toThrow(/Incomplete candidate/);
  expect(() => build([...detail, detail[0]])).toThrow(/Duplicate/);
  const edit = (from: string, to: string) => detail.map(row => row.replace(from, to));
  expect(() => build(edit(";27;", ";99;"))).toThrow(/Unknown Minnesota county/);
  expect(() => build(edit(";0106;", ";0199;"))).toThrow(/Missing Minnesota contest totals/);
  expect(() => build(edit(";20;", ";;"))).toThrow(/Invalid count/);
  expect(() => build(edit(";20;", ";21;"))).toThrow(/Wrong contest total/);
  expect(() => build(edit(";20;", ";21;").map(row => row.replace(";10;", ";9;")))).toThrow(/county sum differs/);
});

it("refuses absent or corrupt cached files offline", async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), "models-mn-files-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  await expect(readInputs(dir, true)).rejects.toThrow(/Missing offline input/);
  const first = join(dir, "20161108");
  mkdirSync(first);
  writeFileSync(join(first, "Cntytbl.txt"), "corrupt");
  await expect(readInputs(dir, true)).rejects.toThrow(/checksum mismatch/);
});

// Optional full check after build:mn. Tests never download state files.
it.skipIf(!existsSync(join(cache, "20261103/ussenate.txt")))("checks all six cycles against the pinned files and MEDSL", async () => {
  const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
  const elections = await readInputs(cache, true);
  expect(elections.size).toBe(6);
  const medsl = countyTables();
  for (const [date, files] of elections) {
    const year = date.slice(0, 4);
    const tables = minnesotaTables(date, files, boundaries.county.rows);
    const houses = tables.filter(t => t.metadata.id.startsWith("house-"));
    expect(houses).toHaveLength(8);
    const portions = [];
    for (const t of houses) for await (const row of t.rows) portions.push(row.id);
    expect(portions).toHaveLength(99);
    expect(new Set(portions).size).toBe(87);
    const statewide = tables.filter(t => !houses.includes(t));
    const president = ["2016", "2020", "2024"].includes(year);
    const expected = [president ? "president" : "governor"].map(office => `${office}-${year}-mn-county`);
    if (year !== "2016" && year !== "2022") expected.push(`senate-${year}-mn-county`);
    if (year === "2018") expected.push("senate-2018-mn-special-county");
    expect(statewide.map(t => t.metadata.id).sort()).toEqual(expected.sort());
    if (president) {
      const reference = medsl.find(t => t.metadata.id === `president-${year}-county`)!;
      const byId = new Map();
      for await (const row of reference.rows) byId.set(row.id, row);
      const table = statewide.find(t => t.metadata.id.startsWith("president-"))!;
      for await (const row of table.rows) expect(row).toEqual(byId.get(row.id));
    }
  }
});
