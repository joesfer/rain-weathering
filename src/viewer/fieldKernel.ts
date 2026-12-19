/**
 * Rebuilds a continuous field from per-surfel values. At a surface point x
 * with normal n,
 *
 *   f(x) = Σ w(|x − s_i|) a_i / Σ w(|x − s_i|)
 *
 * over the surfels s_i within the kernel radius R whose normals are on the
 * same side of the surface as n (SAME_SIDE_MIN_DOT), with the Wendland
 * kernel w(r) = (1 − r/R)^4 (4r/R + 1): smooth, positive inside R and zero
 * beyond it. Categorical values can't be blended, so they take the nearest
 * such surfel's value instead.
 *
 * The page's Field pass evaluates the same sum on the GPU; this is the CPU
 * reference, used for the vertex-transfer cross-check.
 */
import { SAME_SIDE_MIN_DOT } from '../surfels/surfels.ts';
import { forEachCandidate, type LookupGrid } from './lookupGrid.ts';

/** The kernel radius, in surfel spacings, unless the page says otherwise. */
export const DEFAULT_KERNEL_RADIUS_IN_SPACINGS = 2;

export function wendland(r: number, radius: number): number {
  if (r >= radius) return 0;
  const q = r / radius;
  const a = 1 - q;
  return a * a * a * a * (4 * q + 1);
}

export interface FieldQuery {
  readonly grid: LookupGrid;
  /** Values in the grid's sorted order, `components` per surfel. */
  readonly values: Float32Array;
  readonly components: number;
  /** Take the nearest surfel's value instead of blending. */
  readonly nearest: boolean;
}

/**
 * Writes f at (x, y, z) with normal (nx, ny, nz) into `out` at `offset` and
 * returns the total weight; zero means no surfel on this side lies within
 * the radius (a hole in the sampling), and `out` is left as zeros. The
 * grid's cell size is the kernel radius.
 */
export function evaluateField(
  query: FieldQuery,
  x: number, y: number, z: number,
  nx: number, ny: number, nz: number,
  out: Float32Array, offset: number,
): number {
  const { grid, values, components, nearest } = query;
  const { positions, normals } = grid;
  const radius = grid.cellSize;
  const radiusSquared = radius * radius;
  for (let c = 0; c < components; c++) out[offset + c] = 0;
  let total = 0;
  let nearestDistance = Infinity;
  let nearestIndex = -1;

  forEachCandidate(grid, x, y, z, (k) => {
    const dx = positions[3 * k] - x;
    const dy = positions[3 * k + 1] - y;
    const dz = positions[3 * k + 2] - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= radiusSquared) return;
    if (normals[3 * k] * nx + normals[3 * k + 1] * ny + normals[3 * k + 2] * nz < SAME_SIDE_MIN_DOT) return;
    if (nearest) {
      if (d2 < nearestDistance) {
        nearestDistance = d2;
        nearestIndex = k;
      }
      return;
    }
    const w = wendland(Math.sqrt(d2), radius);
    total += w;
    for (let c = 0; c < components; c++) out[offset + c] += w * values[components * k + c];
  });

  if (nearest) {
    if (nearestIndex < 0) return 0;
    for (let c = 0; c < components; c++) out[offset + c] = values[components * nearestIndex + c];
    return 1;
  }
  if (total > 0) for (let c = 0; c < components; c++) out[offset + c] /= total;
  return total;
}
