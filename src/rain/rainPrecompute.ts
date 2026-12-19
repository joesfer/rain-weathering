import type { RainManifest } from '../cache/format.ts';
import type { QuantityToWrite } from '../cache/writeCache.ts';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import type { CacheContents } from '../precompute/surfelPrecompute.ts';
import { surfelQuantityNames as q } from '../cache/format.ts';
import { createRandom } from '../random.ts';
import { RayCaster } from '../rays/rayCaster.ts';
import { gatherRainFlux, gatherSkyVisibility, type SurfelPoints } from './gathering.ts';
import { rainQuantityNames as r } from './rainQuantities.ts';
import { rainDirection, windAzimuthDegrees } from './windDirections.ts';

/**
 * Default rays per surfel for sky visibility. Stratified, 16 rays resolve
 * the view factor to within about one sixteenth; raise it with the
 * precompute's `--visibility-rays` option where drying needs more.
 */
export const SKY_VISIBILITY_RAYS = 16;

export const WIND_DIRECTION_COUNT = 16;

/**
 * How far wind tilts the rain from vertical. 30° is a 2 mm drop falling at
 * about 6.5 m/s in a wind of about 4 m/s, a typical mean wind.
 */
export const WIND_TILT_DEGREES = 30;

/**
 * Half-angle of the cone of directions around each rain direction, for the
 * rain's spread through gusts and drop sizes. 10° is close to the 11° between
 * neighbouring precomputed directions, so blending two of them gives one
 * soft shadow rather than two hard ones.
 */
export const RAIN_CONE_HALF_ANGLE_DEGREES = 10;

/**
 * Default rays per surfel per rain direction, stratified over the cone,
 * set with the precompute's `--rain-rays` option. Only
 * partly shadowed surfels need them: with 32, the error in a penumbra stays
 * within the noise of a reference that lands about 400 drops on each surfel;
 * with 8 or 16 it doesn't.
 */
export const RAYS_PER_RAIN_DIRECTION = 32;

export interface RainOptions {
  readonly spacing: number;
  readonly seed: number;
  readonly skyVisibilityRays?: number;
  readonly raysPerRainDirection?: number;
}

export interface RainContents {
  readonly manifest: RainManifest;
  readonly quantities: Record<string, QuantityToWrite>;
  readonly raysCast: number;
}

/** The rain manifest section: the constants above, with the directions they give. */
function rainManifest(options: RainOptions): RainManifest {
  const windAzimuthsDegrees = Array.from({ length: WIND_DIRECTION_COUNT }, (_, k) => windAzimuthDegrees(k, WIND_DIRECTION_COUNT));
  return {
    skyVisibilityRays: options.skyVisibilityRays ?? SKY_VISIBILITY_RAYS,
    windAzimuthsDegrees,
    windTiltDegrees: WIND_TILT_DEGREES,
    rainDirections: windAzimuthsDegrees.map((a) => rainDirection(a, WIND_TILT_DEGREES)),
    coneHalfAngleDegrees: RAIN_CONE_HALF_ANGLE_DEGREES,
    raysPerRainDirection: options.raysPerRainDirection ?? RAYS_PER_RAIN_DIRECTION,
  };
}

/** Gathers sky visibility and rain flux for surfels on a mesh. */
export function gatherRain(caster: RayCaster, surfels: SurfelPoints, options: RainOptions): RainContents {
  const manifest = rainManifest(options);
  // A stream of its own, so the rays don't reuse the numbers that placed the surfels.
  const random = createRandom(Math.imul(options.seed, 0x9e3779b1) ^ 0x7261696e);
  const visibility = gatherSkyVisibility(caster, surfels, options.spacing, manifest.skyVisibilityRays, random);
  const flux = gatherRainFlux(caster, surfels, options.spacing, {
    rainDirections: manifest.rainDirections.map((d) => [d[0], d[1], d[2]]),
    coneHalfAngleDegrees: manifest.coneHalfAngleDegrees,
    raysPerDirection: manifest.raysPerRainDirection,
  }, random);
  // Rain with no wind falls straight down. No blend of tilted directions
  // reproduces it: a deep vertical recess stays dry under every tilt.
  const calm = gatherRainFlux(caster, surfels, options.spacing, {
    rainDirections: [[0, -1, 0]],
    coneHalfAngleDegrees: manifest.coneHalfAngleDegrees,
    raysPerDirection: manifest.raysPerRainDirection,
  }, random);

  return {
    manifest,
    quantities: {
      [r.skyVisibility]: {
        data: visibility.values,
        components: 1,
        description: 'Sky visibility: cosine-weighted fraction of the hemisphere about the normal that is open sky above the horizon.',
      },
      [r.rainFlux]: {
        data: flux.values,
        components: manifest.windAzimuthsDegrees.length,
        description: 'Rain per unit area per unit intensity, for each wind direction in manifest.rain.',
      },
      [r.calmRainFlux]: {
        data: calm.values,
        components: 1,
        description: 'Rain per unit area per unit intensity with no wind, falling straight down within the same cone.',
      },
    },
    raysCast: visibility.raysCast + flux.raysCast + calm.raysCast,
  };
}

/** Gathers sky visibility and rain flux for the surfels of a precomputed cache. */
export function precomputeRain(
  mesh: TriangleMesh,
  contents: CacheContents,
  rays: Pick<RainOptions, 'skyVisibilityRays' | 'raysPerRainDirection'> = {},
): RainContents {
  const surfels: SurfelPoints = {
    count: contents.manifest.surfelCount,
    positions: contents.quantities[q.surfelPositions].data as Float32Array,
    normals: contents.quantities[q.surfelNormals].data as Float32Array,
  };
  return gatherRain(new RayCaster(mesh), surfels, { spacing: contents.manifest.spacing, seed: contents.manifest.seed, ...rays });
}
