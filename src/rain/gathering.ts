/**
 * Exposure and rain delivery gathered from the surfels: every ray starts at
 * a surfel and asks whether the way out to the sky is clear.
 *
 * Gathering evaluates every surfel directly. Shooting drops down from the
 * sky instead would spread hits in proportion to projected area, leaving
 * small and steep surfels with few hits and noisy flux. Gathering can't
 * model splash, and nothing here does.
 */
import type { Random } from '../random.ts';
import { offsetFromSurface, RAY_ORIGIN_OFFSET_IN_SPACINGS, type RayCaster } from '../rays/rayCaster.ts';
import type { Surfels } from '../surfels/surfels.ts';
import {
  cosineHemisphere,
  frameAround,
  hammersley,
  rotateInSquare,
  toWorld,
  uniformCone,
} from './directionSampling.ts';
import type { Vec3 } from './windDirections.ts';

export type SurfelPoints = Pick<Surfels, 'count' | 'positions' | 'normals'>;

/**
 * Casts rays from surfel `i` along the first `count` unit directions in
 * `directions` (three floats each) and marks in `unoccluded` which reach
 * the sky. Each ray starts `RAY_ORIGIN_OFFSET_IN_SPACINGS` spacings off the
 * surface along the surfel's normal, so it can't hit the surfel's own
 * triangle. Returns how many are unoccluded.
 */
export function unoccludedDirections(
  caster: RayCaster,
  surfels: SurfelPoints,
  i: number,
  spacing: number,
  directions: Float32Array,
  count: number,
  unoccluded: Uint8Array,
): number {
  const origin = new Float32Array(3);
  offsetFromSurface(surfels.positions, surfels.normals, i, RAY_ORIGIN_OFFSET_IN_SPACINGS * spacing, origin);
  const direction = new Float32Array(3);
  let open = 0;
  for (let r = 0; r < count; r++) {
    direction[0] = directions[3 * r];
    direction[1] = directions[3 * r + 1];
    direction[2] = directions[3 * r + 2];
    const clear = !caster.occluded(origin, direction);
    unoccluded[r] = clear ? 1 : 0;
    if (clear) open++;
  }
  return open;
}

export interface GatherResult {
  readonly values: Float32Array;
  /** Rays actually cast; directions that can't reach the sky are skipped. */
  readonly raysCast: number;
}

/**
 * Sky visibility: the cosine-weighted fraction of the hemisphere around each
 * surfel's normal that is open sky, the sky view factor.
 *
 * Directions are cosine-distributed about the normal, so each counts
 * equally. A direction counts as sky only if it points above the horizon
 * (y > 0) and its ray escapes; directions below the horizon look at the
 * ground and are never cast. An unobstructed horizontal surface scores 1,
 * an unobstructed vertical wall 0.5, a downward-facing surface 0.
 */
export function gatherSkyVisibility(
  caster: RayCaster,
  surfels: SurfelPoints,
  spacing: number,
  raysPerSurfel: number,
  random: Random,
): GatherResult {
  const { count, normals } = surfels;
  const values = new Float32Array(count);
  const directions = new Float32Array(3 * raysPerSurfel);
  const unoccluded = new Uint8Array(raysPerSurfel);
  const point = new Float64Array(2);
  const local = new Float64Array(3);
  const tangent = new Float64Array(3);
  const bitangent = new Float64Array(3);
  let raysCast = 0;

  for (let i = 0; i < count; i++) {
    const normal = normals.subarray(3 * i, 3 * i + 3);
    frameAround(normal, tangent, bitangent);
    const shiftU = random();
    const shiftV = random();
    let skyward = 0;
    for (let r = 0; r < raysPerSurfel; r++) {
      hammersley(r, raysPerSurfel, point);
      rotateInSquare(point, shiftU, shiftV);
      cosineHemisphere(point[0], point[1], local);
      toWorld(local, tangent, bitangent, normal, directions, 3 * skyward);
      if (directions[3 * skyward + 1] > 0) skyward++;
    }
    raysCast += skyward;
    values[i] = unoccludedDirections(caster, surfels, i, spacing, directions, skyward, unoccluded) / raysPerSurfel;
  }
  return { values, raysCast };
}

export interface RainFluxOptions {
  /** The direction rain falls along, one per wind direction. */
  readonly rainDirections: readonly Vec3[];
  /** Half-angle of the cone of directions around each, modelling the rain's spread. */
  readonly coneHalfAngleDegrees: number;
  readonly raysPerDirection: number;
}

/**
 * Rain flux per unit area, per unit of rain intensity, for each rain
 * direction d: the average over directions d' sampled uniformly in a small
 * cone around d of max(0, −d'·n), counting only those d' whose ray from the
 * surfel along −d' is unoccluded.
 *
 * Intensity is measured across the rain, on a plane perpendicular to it.
 * Values hold one entry per rain direction for each surfel, surfel after
 * surfel.
 */
export function gatherRainFlux(
  caster: RayCaster,
  surfels: SurfelPoints,
  spacing: number,
  options: RainFluxOptions,
  random: Random,
): GatherResult {
  const { count, normals } = surfels;
  const { rainDirections, raysPerDirection } = options;
  const directionCount = rainDirections.length;
  const cosHalfAngle = Math.cos((options.coneHalfAngleDegrees * Math.PI) / 180);
  const frames = rainDirections.map((d) => {
    const tangent = new Float64Array(3);
    const bitangent = new Float64Array(3);
    frameAround(d, tangent, bitangent);
    return { d, tangent, bitangent };
  });

  const values = new Float32Array(count * directionCount);
  const falling = new Float32Array(3);
  const towardsSky = new Float32Array(3 * raysPerDirection);
  const weights = new Float32Array(raysPerDirection);
  const unoccluded = new Uint8Array(raysPerDirection);
  const point = new Float64Array(2);
  const local = new Float64Array(3);
  let raysCast = 0;

  for (let i = 0; i < count; i++) {
    const nx = normals[3 * i], ny = normals[3 * i + 1], nz = normals[3 * i + 2];
    for (let k = 0; k < directionCount; k++) {
      const { d, tangent, bitangent } = frames[k];
      const shiftU = random();
      const shiftV = random();
      let facing = 0;
      for (let r = 0; r < raysPerDirection; r++) {
        hammersley(r, raysPerDirection, point);
        rotateInSquare(point, shiftU, shiftV);
        uniformCone(point[0], point[1], cosHalfAngle, local);
        toWorld(local, tangent, bitangent, d, falling, 0);
        const weight = -(falling[0] * nx + falling[1] * ny + falling[2] * nz);
        // Rain falling along d' arrives at the surfel from −d'; surfaces facing away get none.
        if (weight <= 0) continue;
        towardsSky[3 * facing] = -falling[0];
        towardsSky[3 * facing + 1] = -falling[1];
        towardsSky[3 * facing + 2] = -falling[2];
        weights[facing] = weight;
        facing++;
      }
      raysCast += facing;
      unoccludedDirections(caster, surfels, i, spacing, towardsSky, facing, unoccluded);
      let flux = 0;
      for (let r = 0; r < facing; r++) if (unoccluded[r]) flux += weights[r];
      values[directionCount * i + k] = flux / raysPerDirection;
    }
  }
  return { values, raysCast };
}
