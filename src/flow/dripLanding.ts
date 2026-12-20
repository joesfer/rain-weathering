import { surfelQuantityNames as q } from '../cache/format.ts';
import type { QuantityToWrite } from '../cache/writeCache.ts';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import type { CacheContents } from '../precompute/surfelPrecompute.ts';
import { offsetFromSurface, RAY_ORIGIN_OFFSET_IN_SPACINGS, RayCaster } from '../rays/rayCaster.ts';
import { buildGrid, type GrowingGrid } from '../surfels/spatialGrid.ts';
import { SAME_SIDE_MIN_DOT } from '../surfels/surfels.ts';

/** Cache quantities the flow adds. */
export const flowQuantityNames = {
  dripLanding: 'dripLanding',
} as const;

/** Value of `dripLanding` for a surfel whose drop leaves the mesh, or that never drips. */
export const NO_LANDING = -1;

/**
 * Radius of the first search for a landing surfel around a drip's hit point,
 * in spacings. Every point of the surface has a surfel on its side within one
 * spacing, so two spacings finds one unless normals disagree.
 */
export const LANDING_SEARCH_RADIUS_IN_SPACINGS = 2;

/**
 * Times the landing search doubles its radius (to 4, 8 and 16 spacings)
 * before it scans every surfel. Water is never dropped for want of a nearby
 * surfel; it lands on the nearest one that qualifies.
 */
const LANDING_SEARCH_DOUBLINGS = 3;

export interface SurfelPoints {
  readonly count: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
}

const DOWN = [0, -1, 0] as const;

/**
 * How far down its face, in spacings, the drop from an upward-facing surfel
 * starts. Every point of the surface lies within one spacing of a surfel,
 * so a face that ends below a surfel with no lower neighbour on it ends
 * within about a spacing; half a spacing more clears the edge.
 */
export const EDGE_STEP_IN_SPACINGS = 1.5;

/** Below this length of the downhill vector (the sine of the slope), a surfel faces straight up. */
const MIN_DOWNHILL_LENGTH = 1e-6;

/**
 * Moves `point` by `distance` along surfel i's downhill direction, the
 * steepest descent in its tangent plane. Returns false, leaving `point`
 * alone, for a surfel facing straight up.
 */
function stepDownhill(normals: Float32Array, i: number, distance: number, point: Float32Array): boolean {
  const nx = normals[3 * i], ny = normals[3 * i + 1], nz = normals[3 * i + 2];
  // -y with its component along the normal removed.
  const gx = nx * ny, gy = ny * ny - 1, gz = nz * ny;
  const length = Math.hypot(gx, gy, gz);
  if (length < MIN_DOWNHILL_LENGTH) return false;
  point[0] += (distance * gx) / length;
  point[1] += (distance * gy) / length;
  point[2] += (distance * gz) / length;
  return true;
}

/**
 * Where water dripping off each surfel lands, if it drips. Downward-facing
 * surfels drip beyond the drip threshold; sideways-facing ones drip from the
 * low points of walls; and any surfel drips at a dead end, a low point from
 * which no path leads to where water leaves (see `buildFlowGraph`). For an
 * upward-facing surfel the drop starts one step past the edge of its face,
 * as water reaching a sharp edge falls from it.
 *
 * A ray is cast straight down from just off the surfel. The surfel it lands
 * on is the nearest one to the hit point that is lower than the source and
 * on the same side of the surface as the hit triangle, whose normal is turned
 * to face the falling drop: a drop landing on top of a thin part can't snap
 * to its underside. Being lower keeps every drip in the order water is
 * routed in.
 *
 * Returns one surfel index per surfel: `NO_LANDING` where the ray escapes the
 * mesh, and for surfels that face straight up.
 */
export function findDripLandings(
  mesh: TriangleMesh,
  surfels: SurfelPoints,
  spacing: number,
  caster: RayCaster = new RayCaster(mesh),
): Int32Array {
  const { count, positions, normals } = surfels;
  const landing = new Int32Array(count).fill(NO_LANDING);
  const search = new LandingSearch(surfels, spacing);
  const origin = new Float32Array(3);
  const faceNormal: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < count; i++) {
    offsetFromSurface(positions, normals, i, RAY_ORIGIN_OFFSET_IN_SPACINGS * spacing, origin);
    if (normals[3 * i + 1] > 0) {
      // An upward-facing surfel drips only at a dead end, where its face
      // ends at an edge too sharp for water to follow round. The drop falls
      // from just past the edge: one step down the face from the surfel.
      if (!stepDownhill(normals, i, EDGE_STEP_IN_SPACINGS * spacing, origin)) continue;
    }
    const hit = caster.firstHit(origin, DOWN);
    if (!hit) continue;
    triangleNormal(mesh, hit.triangle, faceNormal);
    // Face the falling drop: the side of the triangle the ray arrives from.
    if (faceNormal[1] < 0) for (let k = 0; k < 3; k++) faceNormal[k] = -faceNormal[k];
    landing[i] = search.nearest(hit.point, faceNormal, positions[3 * i + 1]);
  }
  return landing;
}

/** The drip landing quantity for a cache, from the surfels already in it. */
export function precomputeDripLandings(
  mesh: TriangleMesh,
  contents: CacheContents,
  caster: RayCaster = new RayCaster(mesh),
): Record<string, QuantityToWrite> {
  const surfels: SurfelPoints = {
    count: contents.manifest.surfelCount,
    positions: contents.quantities[q.surfelPositions].data as Float32Array,
    normals: contents.quantities[q.surfelNormals].data as Float32Array,
  };
  return {
    [flowQuantityNames.dripLanding]: {
      data: findDripLandings(mesh, surfels, contents.manifest.spacing, caster),
      components: 1,
      description: 'Surfel that water dripping straight down from each surfel lands on (for upward-facing surfels, from one step past the edge of the face); -1 where it leaves the mesh or the surfel faces straight up.',
    },
  };
}

/**
 * Nearest qualifying surfel to a point, searching two spacings first and
 * widening until one qualifies. Grids for the wider radii are built only when
 * first needed.
 */
class LandingSearch {
  private readonly grids: Array<GrowingGrid | undefined> = [];

  constructor(
    private readonly surfels: SurfelPoints,
    private readonly spacing: number,
  ) {}

  nearest(point: readonly number[], normal: readonly number[], belowHeight: number): number {
    const { count, positions, normals } = this.surfels;
    let best = NO_LANDING;
    let bestDistanceSquared = Infinity;
    const consider = (j: number, radiusSquared: number) => {
      if (!(positions[3 * j + 1] < belowHeight)) return;
      const dot = normals[3 * j] * normal[0] + normals[3 * j + 1] * normal[1] + normals[3 * j + 2] * normal[2];
      if (dot < SAME_SIDE_MIN_DOT) return;
      const dx = positions[3 * j] - point[0];
      const dy = positions[3 * j + 1] - point[1];
      const dz = positions[3 * j + 2] - point[2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < radiusSquared && d < bestDistanceSquared) {
        best = j;
        bestDistanceSquared = d;
      }
    };

    for (let level = 0; level <= LANDING_SEARCH_DOUBLINGS; level++) {
      const radius = LANDING_SEARCH_RADIUS_IN_SPACINGS * this.spacing * 2 ** level;
      const grid = this.grids[level] ??= buildGrid(radius, positions, count);
      grid.forEachNear(point[0], point[1], point[2], (j) => consider(j, radius * radius));
      if (best !== NO_LANDING) return best;
    }
    for (let j = 0; j < count; j++) consider(j, Infinity);
    return best;
  }
}

function triangleNormal(mesh: TriangleMesh, triangle: number, out: [number, number, number]): void {
  const { positions: p, indices } = mesh;
  const a = 3 * indices[3 * triangle];
  const b = 3 * indices[3 * triangle + 1];
  const c = 3 * indices[3 * triangle + 2];
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz) || 1;
  out[0] = nx / length;
  out[1] = ny / length;
  out[2] = nz / length;
}
