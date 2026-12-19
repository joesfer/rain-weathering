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
 * own density. Each candidate is tested once, so the cost is proportional to
 * the number of candidates.
 *
 * A surfel's area is the share of candidates nearest to it, which measures
 * the patch of surface it stands for.
 *
 * Candidates are never stored: the area pass replays the same seeded stream,
 * so memory holds only the surfels and their grid.
 */
export function sampleSurfels(mesh: TriangleMesh, options: SamplingOptions): Surfels {
  const { spacing, seed } = options;
  const density = options.candidateDensity ?? DEFAULT_CANDIDATE_DENSITY;
  const total = triangleAreas(mesh).reduce((sum, a) => sum + a, 0);
  const candidateCount = Math.ceil((density * total) / (spacing * spacing));

  const accepted = acceptCandidates(mesh, seed, candidateCount, spacing);
  const areas = measureAreas(mesh, seed, candidateCount, accepted, spacing, total / candidateCount);
  return { count: accepted.count, positions: accepted.positions, normals: accepted.normals, areas };
}

interface Accepted {
  readonly count: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
}

function acceptCandidates(mesh: TriangleMesh, seed: number, candidateCount: number, spacing: number): Accepted {
  const stream = new SurfacePointStream(mesh, createRandom(seed));
  const spacingSquared = spacing * spacing;
  // Accepted surfels grow as plain arrays; the grid indexes into them.
  const positions: number[] = [];
  const normals: number[] = [];
  const grid = new GrowingGrid(spacing, positions);

  for (let c = 0; c < candidateCount; c++) {
    stream.next();
    const { position: p, normal: n } = stream;
    const blocked = grid.someNear(p[0], p[1], p[2], (s) =>
      distanceSquared(p, 0, positions, s) < spacingSquared && normalsAgree(n, 0, normals, s));
    if (!blocked) {
      positions.push(p[0], p[1], p[2]);
      normals.push(n[0], n[1], n[2]);
      grid.insert(positions.length / 3 - 1);
    }
  }
  return { count: positions.length / 3, positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

/**
 * Replays the candidate stream, assigns every candidate to its nearest
 * surfel on the same side of the surface, and gives each surfel the area its
 * candidates represent.
 */
function measureAreas(
  mesh: TriangleMesh,
  seed: number,
  candidateCount: number,
  surfels: Accepted,
  spacing: number,
  areaPerCandidate: number,
): Float32Array {
  const { count, positions, normals } = surfels;
  const grid = new GrowingGrid(spacing, positions);
  for (let s = 0; s < count; s++) grid.insert(s);

  const stream = new SurfacePointStream(mesh, createRandom(seed));
  const owned = new Uint32Array(count);
  for (let c = 0; c < candidateCount; c++) {
    stream.next();
    const { position: p, normal: n } = stream;
    let nearest = -1;
    let nearestDistance = Infinity;
    grid.forEachNear(p[0], p[1], p[2], (s) => {
      if (!normalsAgree(n, 0, normals, s)) return;
      const d = distanceSquared(p, 0, positions, s);
      if (d < nearestDistance) {
        nearestDistance = d;
        nearest = s;
      }
    });
    // Acceptance guarantees a same-side surfel within one spacing.
    if (nearest < 0) throw new Error(`Candidate ${c} has no surfel within one spacing.`);
    owned[nearest]++;
  }

  const areas = new Float32Array(count);
  for (let s = 0; s < count; s++) areas[s] = owned[s] * areaPerCandidate;
  return areas;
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
  const stream = new SurfacePointStream(mesh, random);
  const positions = new Float32Array(3 * count);
  const normals = new Float32Array(3 * count);
  for (let c = 0; c < count; c++) {
    stream.next();
    positions.set(stream.position, 3 * c);
    normals.set(stream.normal, 3 * c);
  }
  return { positions, normals };
}

/**
 * A stream of uniformly distributed points on a mesh surface. The triangle
 * is chosen by area through a cumulative distribution and binary search; the
 * point within it by square-root-warped barycentric coordinates. Each point
 * uses three random numbers, so two streams with equal seeds match exactly.
 */
class SurfacePointStream {
  /** The current point and its normal, as 32-bit floats. */
  readonly position = new Float32Array(3);
  readonly normal = new Float32Array(3);
  private readonly cumulative: Float64Array;
  private readonly total: number;

  constructor(private readonly mesh: TriangleMesh, private readonly random: () => number) {
    const areas = triangleAreas(mesh);
    this.cumulative = new Float64Array(areas.length);
    let total = 0;
    for (let t = 0; t < areas.length; t++) {
      total += areas[t];
      this.cumulative[t] = total;
    }
    this.total = total;
  }

  next(): void {
    const { positions: p, normals: n, indices } = this.mesh;
    const t = findTriangle(this.cumulative, this.random() * this.total);
    const a = indices[3 * t], b = indices[3 * t + 1], d = indices[3 * t + 2];
    const r1 = Math.sqrt(this.random());
    const r2 = this.random();
    const wa = 1 - r1, wb = r1 * (1 - r2), wd = r1 * r2;
    for (let k = 0; k < 3; k++) {
      this.position[k] = wa * p[3 * a + k] + wb * p[3 * b + k] + wd * p[3 * d + k];
      this.normal[k] = wa * n[3 * a + k] + wb * n[3 * b + k] + wd * n[3 * d + k];
    }
    const len = Math.hypot(this.normal[0], this.normal[1], this.normal[2]);
    if (len > 0) {
      for (let k = 0; k < 3; k++) this.normal[k] /= len;
    } else {
      faceNormal(p, a, b, d, this.normal);
    }
  }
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

function faceNormal(p: Float32Array, a: number, b: number, d: number, out: Float32Array): void {
  const ux = p[3 * b] - p[3 * a], uy = p[3 * b + 1] - p[3 * a + 1], uz = p[3 * b + 2] - p[3 * a + 2];
  const vx = p[3 * d] - p[3 * a], vy = p[3 * d + 1] - p[3 * a + 1], vz = p[3 * d + 2] - p[3 * a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  out[0] = nx / len;
  out[1] = ny / len;
  out[2] = nz / len;
}
