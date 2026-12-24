import { surfelQuantityNames as q } from '../cache/format.ts';
import type { Cache } from '../cache/readCache.ts';
import type { FlowGraph } from '../flow/flowGraph.ts';
import { rainQuantityNames } from '../rain/rainQuantities.ts';
import type { Surfels } from '../surfels/surfels.ts';

/** What every material weathers from: the surfels, the water's paths over them, and the rain and sky each one sees. */
export interface WeatheringInputs extends Surfels {
  readonly spacing: number;
  readonly graph: FlowGraph;
  /** Share of the sky each surfel sees, 0 to 1. */
  readonly skyVisibility: ArrayLike<number>;
  /** Calm rain per unit area per unit intensity, one per surfel. */
  readonly calmRain: ArrayLike<number>;
  /** Wind-driven rain per unit area, `directions` values per surfel, surfel after surfel. */
  readonly windRain?: ArrayLike<number>;
  readonly directions?: number;
}

/** Everything a material needs from a cache, except the flow graph. */
export async function loadWeatheringInputs(cache: Cache): Promise<Omit<WeatheringInputs, 'graph'>> {
  const [positions, normals, areas, skyVisibility, calmRain, windRain] = await Promise.all([
    cache.load(q.surfelPositions, 'float32'),
    cache.load(q.surfelNormals, 'float32'),
    cache.load(q.surfelAreas, 'float32'),
    cache.load(rainQuantityNames.skyVisibility, 'float32'),
    cache.load(rainQuantityNames.calmRainFlux, 'float32'),
    cache.load(rainQuantityNames.rainFlux, 'float32'),
  ]);
  const count = cache.manifest.surfelCount;
  return {
    count, positions, normals, areas, spacing: cache.manifest.spacing,
    skyVisibility, calmRain, windRain, directions: windRain.length / count,
  };
}

/** Model units per metre, from the model's bounding box height and its real height. */
export function unitsPerMetre(positions: Float32Array, count: number, realHeightMetres: number): number {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < count; i++) {
    const y = positions[3 * i + 1];
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  return (hi - lo) / realHeightMetres;
}

/** Rain landing on each surfel per unit area: calm rain, and wind-driven rain averaged over its directions. */
export function meanRain({ count, calmRain, windRain, directions = 0 }: WeatheringInputs, windShare: number): Float64Array {
  const landed = Float64Array.from(calmRain);
  if (windRain === undefined || directions === 0) return landed;
  for (let i = 0; i < count; i++) {
    let wind = 0;
    for (let d = 0; d < directions; d++) wind += windRain[i * directions + d];
    landed[i] = (1 - windShare) * calmRain[i] + (windShare * wind) / directions;
  }
  return landed;
}
