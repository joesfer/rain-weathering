import { surfelQuantityNames as q } from '../cache/format.ts';
import type { Cache } from '../cache/readCache.ts';
import type { FlowView } from '../flow/flowView.ts';
import { rainQuantityNames } from '../rain/rainQuantities.ts';
import { linearMapping, logMapping } from '../viewer/colourMapping.ts';
import type { SurfelAttribute } from '../viewer/surfelAttributes.ts';
import { defaultPatinaOptions, runPatina, unitsPerMetre, type PatinaOptions, type PatinaYear } from './patinaYears.ts';

/** How many surfel spacings the default rivulet width spans: fewer and streaks follow the sampling. */
export const DEFAULT_RIVULET_WIDTH_IN_SPACINGS = 4;

export interface PatinaView {
  readonly options: PatinaOptions;
  /** The last year of the latest run. */
  current(): PatinaYear;
  /** Reruns the years over the flow view's current graph, after a routing or drip change. */
  update(): void;
  readonly attributes: ReadonlyMap<string, SurfelAttribute>;
}

/**
 * Runs the patina years over a cache's flow graph for the page. Options not
 * given keep their defaults, except the rivulet width, which defaults to
 * `DEFAULT_RIVULET_WIDTH_IN_SPACINGS` spacings at the given real height.
 */
export async function loadPatinaView(cache: Cache, flow: FlowView, given: Partial<PatinaOptions>): Promise<PatinaView> {
  const [positions, normals, areas, calmRain, windRain] = await Promise.all([
    cache.load(q.surfelPositions, 'float32'),
    cache.load(q.surfelNormals, 'float32'),
    cache.load(q.surfelAreas, 'float32'),
    cache.load(rainQuantityNames.calmRainFlux, 'float32'),
    cache.load(rainQuantityNames.rainFlux, 'float32'),
  ]);
  const count = cache.manifest.surfelCount;
  const spacing = cache.manifest.spacing;
  const realHeightMetres = given.realHeightMetres ?? defaultPatinaOptions.realHeightMetres;
  const metresPerSpacing = spacing / unitsPerMetre(positions, count, realHeightMetres);
  const options: PatinaOptions = {
    ...defaultPatinaOptions,
    rivuletWidthMetres: DEFAULT_RIVULET_WIDTH_IN_SPACINGS * metresPerSpacing,
    ...given,
  };
  const run = () => runPatina({
    count, positions, normals, areas, spacing, graph: flow.current().graph,
    calmRain, windRain, directions: windRain.length / count,
  }, options);
  let last = run();
  const attributes = new Map<string, SurfelAttribute>([
    ['patinaColour', { label: `Patina colour after ${options.years} years (0 dark, 1 green)`, values: () => ({ values: last.colour, mapping: { kind: 'linear', low: 0, high: 1 } }) }],
    ['wettability', { label: `Wettability after ${options.years} years`, values: () => ({ values: last.wettability, mapping: linearMapping(last.wettability) }) }],
    ['patinaFlow', {
      label: `Accumulated flow in year ${options.years}, with patina (log)`,
      values: () => {
        const values = Float32Array.from(last.routed.accumulated);
        return { values, mapping: logMapping(values) };
      },
    }],
  ]);
  return { options, attributes, current: () => last, update() { last = run(); } };
}
