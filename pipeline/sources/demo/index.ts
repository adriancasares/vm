import { STATES } from "../boundaries/states.ts";
import { voteTable } from "../votes.ts";

// Fictional percentage-point margins for a mix of close contests and safe states.
// These are design fixtures, never sourced from an election.
export const margins: Record<string, number> = {
  AL: -21, AK: -11, AZ: -3, AR: -26, CA: 25, CO: 10, CT: 14, DE: 16, DC: 72, FL: -7,
  GA: 2, HI: 23, ID: -29, IL: 12, IN: -16, IA: -8, KS: -12, KY: -19, LA: -20, ME: 6,
  MD: 21, MA: 30, MI: 1, MN: 5, MS: -14, MO: -13, MT: -17, NE: -18, NV: -2, NH: 4,
  NJ: 9, NM: 8, NY: 18, NC: -1, ND: -28, OH: -6, OK: -30, OR: 15, PA: 0, RI: 20,
  SC: -9, SD: -24, TN: -22, TX: -4, UT: -16, VT: 31, VA: 5, WA: 19, WV: -34, WI: 0.5,
  WY: -37,
};

export function demoTable() {
  const votes = STATES.map(({ fips, abbr }) => {
    const dem = 4900 + margins[abbr] * 50;
    return { id: fips, dem, rep: 9800 - dem, other: 200, total: 10000 };
  });
  return voteTable({
    id: "demo-state", revision: "1", geography: { level: "state", vintage: "us-2024" },
    coverage: "complete", source: "Synthetic demo • fictional vote counts", sourceVersion: "1",
    license: "Project-authored synthetic fixture",
  }, votes);
}
