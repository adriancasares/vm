/**
 * Fixture values for stories. Margins are (dem − rep) / total votes, from nov25's
 * certified results unless noted.
 */
import { statePostal } from '@models/map';
import counties from './president-2024-county.json';

/** President 2024, by state (postal codes). */
export const PRESIDENT_2024 = {
  AL: -0.306, AK: -0.138, AZ: -0.055, AR: -0.306, CA: 0.201, CO: 0.11, CT: 0.145, DE: 0.147, DC: 0.838, FL: -0.131,
  GA: -0.022, HI: 0.231, ID: -0.365, IL: 0.11, IN: -0.19, IA: -0.133, KS: -0.161, KY: -0.306, LA: -0.22, ME: 0.069,
  MD: 0.288, MA: 0.253, MI: -0.014, MN: 0.043, MS: -0.229, MO: -0.184, MT: -0.199, NE: -0.206, NV: -0.031, NH: 0.028,
  NJ: 0.059, NM: 0.06, NY: 0.127, NC: -0.032, ND: -0.368, OH: -0.112, OK: -0.343, OR: 0.144, PA: -0.017, RI: 0.139,
  SC: -0.179, SD: -0.292, TN: -0.297, TX: -0.137, UT: -0.216, VT: 0.318, VA: 0.058, WA: 0.183, WV: -0.419, WI: -0.009,
  WY: -0.462,
};

/** President 2024, by county FIPS. */
export const PRESIDENT_2024_COUNTIES: Record<string, number> = counties;

/** President 2024 in the split-elector districts. Approximate, rounded; nov25 has no district results. */
export const PRESIDENT_2024_SPLIT_CDS = { 'ME-01': 0.23, 'ME-02': -0.09, 'NE-01': -0.13, 'NE-02': 0.046, 'NE-03': -0.51 };

/** Senate 2022, by state. States without a race are missing. */
export const SENATE_2022 = {
  AL: -0.357, AZ: 0.049, AR: -0.346, CA: 0.221, CO: 0.146, FL: -0.164, GA: 0.01, HI: 0.452, ID: -0.319, IL: 0.153,
  IN: -0.207, IA: -0.122, KS: -0.23, KY: -0.236, LA: -0.286, MD: 0.317, MO: -0.137, NV: 0.008, NH: 0.092, NY: 0.14,
  NC: -0.032, ND: -0.314, OH: -0.061, OK: -0.322, OR: 0.149, PA: 0.049, SC: -0.259, SD: -0.435, VT: 0.404, WA: 0.145,
  WI: -0.01,
};

/**
 * Synthetic district values: the state's 2024 margin plus a deterministic spread
 * per district. Not real results; for exercising district fills only.
 */
export function syntheticDistrict(id: string): number {
  const state = PRESIDENT_2024[statePostal(id.slice(0, 2)) as keyof typeof PRESIDENT_2024] ?? 0;
  const x = Math.sin(Number(id) * 12.9898) * 43758.5453;
  return Math.max(-0.8, Math.min(0.8, state + (x - Math.floor(x) - 0.5) * 0.6));
}
