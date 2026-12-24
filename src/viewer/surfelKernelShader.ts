import { SAME_SIDE_MIN_DOT } from '../surfels/surfels.ts';

/**
 * The kernel sum over surfels in WGSL, for every pass that rebuilds a field
 * per pixel. `fieldKernel.ts` is the CPU reference: `wendland` here is its
 * `wendland`, and the loop is its `forEachCandidate` with the distance and
 * same-side tests.
 */

/** The Wendland kernel's weight at a squared distance `d2` inside `radius`. */
export const WENDLAND_WGSL = /* wgsl */ `
fn wendland(d2: f32, radius: f32) -> f32 {
  let q = sqrt(d2) / radius;
  let a = 1.0 - q;
  return a * a * a * a * (4.0 * q + 1.0);
}
`;

/**
 * WGSL statements that run `body` for each surfel within the kernel radius of
 * a point `x: vec3f` and on the same side of the surface as its normal
 * `n: vec3f`. `body` sees the surfel's sorted index `k`, its squared distance
 * `d2` and the `radius`; `continue` moves on to the next surfel.
 *
 * `grid` names a uniform with the lookup grid's `origin`, `cellSize` (the
 * kernel radius) and `dims`. The shader must also bind `cellStart`,
 * `surfelPositions` and `surfelNormals`.
 */
export function forEachSurfelInReach(grid: string, body: string): string {
  return /* wgsl */ `
  let radius = ${grid}.cellSize;
  let cell = vec3i(floor((x - ${grid}.origin) / radius));
  let low = max(cell - 1, vec3i(0));
  let high = min(cell + 1, ${grid}.dims - 1);
  for (var iz = low.z; iz <= high.z; iz++) {
    for (var iy = low.y; iy <= high.y; iy++) {
      if (low.x > high.x) { continue; }
      // Cells adjacent along x are adjacent in memory: each row of three is one range.
      let row = ${grid}.dims.x * (iy + ${grid}.dims.y * iz);
      let end = cellStart[row + high.x + 1];
      for (var k = cellStart[row + low.x]; k < end; k++) {
        let d = surfelPositions[k].xyz - x;
        let d2 = dot(d, d);
        if (d2 >= radius * radius || dot(surfelNormals[k].xyz, n) < ${SAME_SIDE_MIN_DOT}) { continue; }
        ${body}
      }
    }
  }
`;
}
