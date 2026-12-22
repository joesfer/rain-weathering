import { smoothstep, type Site } from './site.ts';

/**
 * Wear of the stone. Water in the pores loosens grains as it freezes, dries
 * and leaves salts, so wear follows how damp the stone is and how much water
 * runs over it. Cracks open where the wear has gone furthest.
 *
 * The cracks themselves are about 1 mm wide, finer than the surfels, so the
 * display draws them. Here is only how cracked the stone is around a surfel.
 */

/** Grains lost from stone that is always damp, in mm per year. A guess. */
const GRIT_PER_YEAR = 0.03;

/** Depth of stone lost as grains each year, in mm. */
export function grainsPerYear(site: Site, i: number): number {
  return GRIT_PER_YEAR * site.damp[i] * (0.35 + 0.65 * smoothstep(0, 8, site.supply[i])) * (1 + 0.5 * site.noise(i, 0.08, 70));
}

/** How cracked stone is, 0 to 1, once it has lost `grit` mm. The display uses the same limits. */
export const CRACKS_FROM = 0.2;
export const CRACKS_TO = 1.2;
export function cracked(grit: number): number {
  return smoothstep(CRACKS_FROM, CRACKS_TO, grit);
}
