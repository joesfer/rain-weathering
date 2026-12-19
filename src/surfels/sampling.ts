import { createRandom } from '../random.ts';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import { triangleAreas } from '../mesh/triangleMesh.ts';
import { GrowingGrid } from './spatialGrid.ts';
import { distanceSquared, normalsAgree, type Surfels } from './surfels.ts';

export interface SamplingOptions {
  /** Minimum distance between two surfels on the same side of the surface. */
  readonly spacing: number;
  readonly seed: number;
  /**
   * Candidate points generated per spacing-squared of surface area. More
   * candidates fill the surface more completely and measure areas more
   * accurately, at the cost of time.
   */
  readonly candidateDensity?: number;
}

const DEFAULT_CANDIDATE_DENSITY = 16;

/**
 * Samples a mesh into Poisson-disk surfels.
 *
 * Dense random candidates are spread over the surface by area, then accepted
 * in turn unless an accepted surfel on the same side of the surface lies
 * closer than the spacing. Every rejected candidate therefore has a surfel
 * within one spacing, so the surface is covered down to the candidates'
 * own density.
 *
 * A surfel's area is the share of candidates nearest to it, which measures
 * the patch of surface it stands for.
 */
export function sampleSurfels(mesh: TriangleMesh, options: SamplingOptions): Surfels {
  const { spacing, seed } = options;
  const random = createRandom(seed);
  const candidates = sampleCandidates(mesh, options.candidateDensity ?? DEFAULT_CANDIDATE_DENSITY, spacing, random);
  const candidateCount = candidates.positions.length / 3;

  // Accept candidates in their random generation order.
  const spacingSquared = spacing * spacing;
  const grid = new GrowingGrid(spacing, candidates.positions);
  const accepted: number[] = [];
  for (let c = 0; c < candidateCount; c++) {
    let blocked = false;
    grid.forEachNear(
      candidates.positions[3 * c], candidates.positions[3 * c + 1], candidates.positions[3 * c + 2],
      (other) => {
        if (!blocked
          && distanceSquared(candidates.positions, c, candidates.positions, other) < spacingSquared
          && normalsAgree(candidates.normals, c, candidates.normals, other)) {
          blocked = true;
        }
      },
    );
    if (!blocked) {
      accepted.push(c);
      grid.insert(c);
    }
  }

  const count = accepted.length;
  const positions = new Float32Array(3 * count);
  const normals = new Float32Array(3 * count);
  for (let s = 0; s < count; s++) {
    const c = accepted[s];
    positions.set(candidates.positions.subarray(3 * c, 3 * c + 3), 3 * s);
    normals.set(candidates.normals.subarray(3 * c, 3 * c + 3), 3 * s);
  }

  const areas = measureAreas(positions, normals, count, candidates, candidateCount, spacing);
  return { count, positions, normals, areas };
}

interface Candidates {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly areaPerCandidate: number;
}

function sampleCandidates(mesh: TriangleMesh, density: number, spacing: number, random: () => number): Candidates {
  const total = triangleAreas(mesh).reduce((sum, a) => sum + a, 0);
  const count = Math.ceil((density * total) / (spacing * spacing));
  const { positions, normals } = samplePointsOnSurface(mesh, count, random);
  return { positions, normals, areaPerCandidate: count > 0 ? total / count : 0 };
}

/**
 * Spreads `count` independent random points over the surface, uniformly by
 * area, each with the mesh's interpolated normal at that point.
 */
export function samplePointsOnSurface(
  mesh: TriangleMesh,
  count: number,
  random: () => number,
): { positions: Float32Array; normals: Float32Array } {
  const areas = triangleAreas(mesh);
  const cumulative = new Float64Array(areas.length);
  let total = 0;
  for (let t = 0; t < areas.length; t++) {
    total += areas[t];
    cumulative[t] = total;
  }
  const positions = new Float32Array(3 * count);
  const normals = new Float32Array(3 * count);
  const { positions: p, normals: n, indices } = mesh;

  for (let c = 0; c < count; c++) {
    const t = findTriangle(cumulative, random() * total);
    const a = indices[3 * t], b = indices[3 * t + 1], d = indices[3 * t + 2];
    // Uniform barycentric coordinates over the triangle.
    const r1 = Math.sqrt(random());
    const r2 = random();
    const wa = 1 - r1, wb = r1 * (1 - r2), wd = r1 * r2;
    for (let k = 0; k < 3; k++) {
      positions[3 * c + k] = wa * p[3 * a + k] + wb * p[3 * b + k] + wd * p[3 * d + k];
      normals[3 * c + k] = wa * n[3 * a + k] + wb * n[3 * b + k] + wd * n[3 * d + k];
    }
    const len = Math.hypot(normals[3 * c], normals[3 * c + 1], normals[3 * c + 2]);
    if (len > 0) {
      for (let k = 0; k < 3; k++) normals[3 * c + k] /= len;
    } else {
      faceNormal(p, a, b, d, normals, c);
    }
  }
  return { positions, normals };
}

/** Index of the first triangle whose cumulative area reaches `target`. */
function findTriangle(cumulative: Float64Array, target: number): number {
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function faceNormal(p: Float32Array, a: number, b: number, d: number, out: Float32Array, c: number): void {
  const ux = p[3 * b] - p[3 * a], uy = p[3 * b + 1] - p[3 * a + 1], uz = p[3 * b + 2] - p[3 * a + 2];
  const vx = p[3 * d] - p[3 * a], vy = p[3 * d + 1] - p[3 * a + 1], vz = p[3 * d + 2] - p[3 * a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  out[3 * c] = nx / len;
  out[3 * c + 1] = ny / len;
  out[3 * c + 2] = nz / len;
}

/**
 * Assigns every candidate to its nearest surfel on the same side of the
 * surface, and gives each surfel the area its candidates represent.
 */
function measureAreas(
  positions: Float32Array,
  normals: Float32Array,
  count: number,
  candidates: Candidates,
  candidateCount: number,
  spacing: number,
): Float32Array {
  const grid = new GrowingGrid(spacing, positions);
  for (let s = 0; s < count; s++) grid.insert(s);

  const owned = new Uint32Array(count);
  for (let c = 0; c < candidateCount; c++) {
    let nearest = -1;
    let nearestDistance = Infinity;
    grid.forEachNear(
      candidates.positions[3 * c], candidates.positions[3 * c + 1], candidates.positions[3 * c + 2],
      (s) => {
        if (!normalsAgree(candidates.normals, c, normals, s)) return;
        const d = distanceSquared(candidates.positions, c, positions, s);
        if (d < nearestDistance) {
          nearestDistance = d;
          nearest = s;
        }
      },
    );
    // Acceptance guarantees a same-side surfel within one spacing.
    if (nearest < 0) throw new Error(`Candidate ${c} has no surfel within one spacing.`);
    owned[nearest]++;
  }

  const areas = new Float32Array(count);
  for (let s = 0; s < count; s++) areas[s] = owned[s] * candidates.areaPerCandidate;
  return areas;
}
