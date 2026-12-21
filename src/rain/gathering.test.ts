import { beforeAll, describe, expect, it } from 'vitest';
import { cantileverDimensions, createCantilever } from '../mesh/cantilever.ts';
import { surfaceArea } from '../mesh/triangleMesh.ts';
import { createRandom } from '../random.ts';
import { RayCaster } from '../rays/rayCaster.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import { buildGrid } from '../surfels/spatialGrid.ts';
import { SAME_SIDE_MIN_DOT, type Surfels } from '../surfels/surfels.ts';
import { frameAround, uniformCone } from './directionSampling.ts';
import { gatherRain, RAIN_CONE_HALF_ANGLE_DEGREES, type RainContents } from './rainPrecompute.ts';
import { rainQuantityNames as r } from './rainQuantities.ts';

const mesh = createCantilever();
const caster = new RayCaster(mesh);
const spacing = 0.1;
// Dense candidates measure surfel areas finely, so the reference below,
// which divides hit counts by area, isn't dominated by the areas' own noise.
const candidateDensity = 256;
const areaPerCandidate = surfaceArea(mesh) / Math.ceil((candidateDensity * surfaceArea(mesh)) / (spacing * spacing));

let surfels: Surfels;
let rain: RainContents;
let visibility: Float32Array;
let flux: Float32Array;
let directionCount: number;

beforeAll(() => {
  surfels = sampleSurfels(mesh, { spacing, seed: 7, candidateDensity });
  rain = gatherRain(caster, surfels, { spacing, seed: 7 });
  visibility = rain.quantities[r.skyVisibility].data as Float32Array;
  flux = rain.quantities[r.rainFlux].data as Float32Array;
  directionCount = rain.manifest.windAzimuthsDegrees.length;
}, 30_000);

const { plinth, slab } = cantileverDimensions;
const slabTop = slab.center[1] + slab.size[1] / 2;
const slabBottom = slab.center[1] - slab.size[1] / 2;
const plinthLeft = plinth.center[0] - plinth.size[0] / 2;

/** Surfels whose normal is close to `normal` and that lie on the plane `axis = value`. */
function surfelsOn(normal: readonly number[], axis: number, value: number): number[] {
  const found: number[] = [];
  for (let i = 0; i < surfels.count; i++) {
    const n = surfels.normals.subarray(3 * i, 3 * i + 3);
    if (n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2] > 0.99
      && Math.abs(surfels.positions[3 * i + axis] - value) < 1e-4) found.push(i);
  }
  return found;
}

describe('sky visibility', () => {
  it('is 1 on the slab top and 0 on its underside', () => {
    const top = surfelsOn([0, 1, 0], 1, slabTop);
    const underside = surfelsOn([0, -1, 0], 1, slabBottom);
    expect(top.length).toBeGreaterThan(100);
    expect(underside.length).toBeGreaterThan(100);
    for (const i of top) expect(visibility[i]).toBeGreaterThan(0.99);
    for (const i of underside) expect(visibility[i]).toBeLessThan(0.01);
  });

  it('is a half on an open vertical wall, whose lower half looks at the ground', () => {
    const wall = surfelsOn([-1, 0, 0], 0, plinthLeft);
    expect(wall.length).toBeGreaterThan(50);
    let sum = 0;
    for (const i of wall) {
      expect(visibility[i]).toBeCloseTo(0.5, 1);
      sum += visibility[i];
    }
    expect(sum / wall.length).toBeCloseTo(0.5, 2);
  });
});

describe('rain flux', () => {
  it('reaches the slab top from every wind direction, and its underside from none', () => {
    const top = surfelsOn([0, 1, 0], 1, slabTop);
    const underside = surfelsOn([0, -1, 0], 1, slabBottom);
    // The mean of cos over a uniform cone of half-angle a around d is (1 + cos a) / 2 times cos at d.
    const cone = (RAIN_CONE_HALF_ANGLE_DEGREES * Math.PI) / 180;
    const expected = Math.cos((rain.manifest.windTiltDegrees * Math.PI) / 180) * (1 + Math.cos(cone)) / 2;
    for (let k = 0; k < directionCount; k++) {
      for (const i of top) expect(flux[directionCount * i + k]).toBeCloseTo(expected, 2);
      for (const i of underside) expect(flux[directionCount * i + k]).toBe(0);
    }
  });

  it.each([0, 5, 11])('matches drops shot down from the sky, for wind direction %i', (k) => {
    const drops = 1_000_000;
    const reference = shootDrops(rain.manifest.rainDirections[k], drops, 1000 + k);

    // Per surfel: (gathered - reference) / reference noise. The reference's
    // noise is the Poisson noise of its hit count and the multinomial noise
    // of the candidate count that measured the surfel's area.
    let sum = 0;
    let sumSquares = 0;
    let outliers = 0;
    let gatheredTotal = 0;
    let referenceTotal = 0;
    for (let i = 0; i < surfels.count; i++) {
      const area = surfels.areas[i];
      const gathered = flux[directionCount * i + k];
      const hits = reference.hits[i];
      const measured = (hits * reference.fluxPerDrop) / area;
      const candidates = area / areaPerCandidate;
      const relativeAreaNoise = 1 / Math.sqrt(candidates);
      const sigma = Math.hypot((Math.sqrt(hits + 1) * reference.fluxPerDrop) / area, measured * relativeAreaNoise);
      const z = (gathered - measured) / sigma;
      sum += z;
      sumSquares += z * z;
      if (Math.abs(z) > 4) outliers++;
      gatheredTotal += gathered * area;
      referenceTotal += hits * reference.fluxPerDrop;
    }
    const meanZ = sum / surfels.count;
    const rmsZ = Math.sqrt(sumSquares / surfels.count);
    expect(Math.abs(meanZ)).toBeLessThan(0.1);
    expect(rmsZ).toBeLessThan(1.2);
    expect(outliers / surfels.count).toBeLessThan(0.005);
    // Over the whole scene, rain delivered agrees to within the noise of the
    // drop count and of the candidate counts that measured each face's area
    // (a few tenths of a percent each).
    expect(Math.abs(gatheredTotal / referenceTotal - 1)).toBeLessThan(0.015);
  }, 30_000);
});

/**
 * The brute-force reference: drops fall from a plane above the scene along
 * directions sampled in the rain's cone, each carrying an equal share of
 * the rain crossing that plane. Each hit goes to the nearest surfel on the
 * same side of the surface as the triangle hit.
 */
function shootDrops(direction: readonly number[], drops: number, seed: number): { hits: Uint32Array; fluxPerDrop: number } {
  const random = createRandom(seed);
  const { center, radius } = boundingSphere(mesh.positions);
  const cosHalfAngle = Math.cos((RAIN_CONE_HALF_ANGLE_DEGREES * Math.PI) / 180);
  const coneTangent = new Float64Array(3);
  const coneBitangent = new Float64Array(3);
  frameAround(direction, coneTangent, coneBitangent);
  const local = new Float64Array(3);
  const d = new Float64Array(3);
  const tangent = new Float64Array(3);
  const bitangent = new Float64Array(3);
  const origin = new Float64Array(3);
  const grid = buildGrid(2 * spacing, surfels.positions, surfels.count);
  const hits = new Uint32Array(surfels.count);
  // Each drop's plane is a square of side 2·radius perpendicular to its direction, covering the scene.
  const fluxPerDrop = (4 * radius * radius) / drops;

  for (let drop = 0; drop < drops; drop++) {
    uniformCone(random(), random(), cosHalfAngle, local);
    for (let c = 0; c < 3; c++) d[c] = local[0] * coneTangent[c] + local[1] * coneBitangent[c] + local[2] * direction[c];
    frameAround(d, tangent, bitangent);
    const u = (2 * random() - 1) * radius;
    const v = (2 * random() - 1) * radius;
    for (let c = 0; c < 3; c++) origin[c] = center[c] - 1.5 * radius * d[c] + u * tangent[c] + v * bitangent[c];
    const hit = caster.firstHit(origin, d);
    if (!hit) continue;
    const normal = triangleNormalAt(hit.point, d);
    let nearest = -1;
    let nearestDistance = Infinity;
    grid.forEachNear(hit.point[0], hit.point[1], hit.point[2], (s) => {
      const n = surfels.normals;
      if (n[3 * s] * normal[0] + n[3 * s + 1] * normal[1] + n[3 * s + 2] * normal[2] < SAME_SIDE_MIN_DOT) return;
      const dx = surfels.positions[3 * s] - hit.point[0];
      const dy = surfels.positions[3 * s + 1] - hit.point[1];
      const dz = surfels.positions[3 * s + 2] - hit.point[2];
      const distance = dx * dx + dy * dy + dz * dz;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = s;
      }
    });
    if (nearest < 0) throw new Error(`Drop ${drop} hit a point with no surfel near it.`);
    hits[nearest]++;
  }
  return { hits, fluxPerDrop };
}

function boundingSphere(positions: Float32Array): { center: number[]; radius: number } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < positions.length; v += 3) {
    for (let c = 0; c < 3; c++) {
      min[c] = Math.min(min[c], positions[v + c]);
      max[c] = Math.max(max[c], positions[v + c]);
    }
  }
  const center = min.map((m, c) => (m + max[c]) / 2);
  return { center, radius: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2 };
}

/**
 * The normal of the triangle containing `point` that faces against
 * `direction`, found by testing every triangle: the scene is tiny, and this
 * keeps the reference independent of the ray caster's triangle numbering.
 */
function triangleNormalAt(point: readonly number[], direction: ArrayLike<number>): number[] {
  const { positions: p, normals, indices } = mesh;
  for (let t = 0; t < indices.length / 3; t++) {
    const a = indices[3 * t], b = indices[3 * t + 1], c = indices[3 * t + 2];
    const n = [normals[3 * a], normals[3 * a + 1], normals[3 * a + 2]];
    if (n[0] * direction[0] + n[1] * direction[1] + n[2] * direction[2] >= 0) continue;
    const ap = [0, 1, 2].map((k) => point[k] - p[3 * a + k]);
    if (Math.abs(ap[0] * n[0] + ap[1] * n[1] + ap[2] * n[2]) > 1e-4) continue;
    if (insideTriangle(point, p, a, b, c, n)) return n;
  }
  throw new Error(`No triangle facing the drop contains (${point.join(', ')}).`);
}

function insideTriangle(point: readonly number[], p: Float32Array, a: number, b: number, c: number, n: number[]): boolean {
  const corners = [a, b, c];
  for (let e = 0; e < 3; e++) {
    const from = corners[e], to = corners[(e + 1) % 3];
    const edge = [0, 1, 2].map((k) => p[3 * to + k] - p[3 * from + k]);
    const toPoint = [0, 1, 2].map((k) => point[k] - p[3 * from + k]);
    const cross = [
      edge[1] * toPoint[2] - edge[2] * toPoint[1],
      edge[2] * toPoint[0] - edge[0] * toPoint[2],
      edge[0] * toPoint[1] - edge[1] * toPoint[0],
    ];
    if (cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] < -1e-6) return false;
  }
  return true;
}

describe('calm rain', () => {
  it('falls straight down: the slab top and the open plinth top are wet, beneath the slab and the walls are dry', () => {
    const calm = rain.quantities[r.calmRainFlux].data as Float32Array;
    const plinthTop = plinth.center[1] + plinth.size[1] / 2;
    const slabHalf = slab.size[0] / 2;
    for (const i of surfelsOn([0, 1, 0], 1, slabTop)) expect(calm[i]).toBeGreaterThan(0.98);
    let open = 0;
    let sheltered = 0;
    for (const i of surfelsOn([0, 1, 0], 1, plinthTop)) {
      const x = Math.abs(surfels.positions[3 * i]);
      const z = Math.abs(surfels.positions[3 * i + 2]);
      // Clear of the slab's shadow by more than the cone's spread.
      if (Math.max(x, z) > slabHalf + 0.2) { expect(calm[i]).toBeGreaterThan(0.98); open++; }
      if (Math.max(x, z) < slabHalf - 0.25) { expect(calm[i]).toBe(0); sheltered++; }
    }
    expect(open).toBeGreaterThan(5);
    expect(sheltered).toBeGreaterThan(20);
    for (const i of surfelsOn([-1, 0, 0], 0, plinthLeft)) expect(calm[i]).toBeLessThan(0.1);
  });
});
