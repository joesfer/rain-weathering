import { surfelQuantityNames as q } from '../cache/format.ts';
import type { Cache } from '../cache/readCache.ts';
import type { FlowView } from '../flow/flowView.ts';
import { rainQuantityNames } from '../rain/rainQuantities.ts';
import { linearMapping, logMapping } from '../viewer/colourMapping.ts';
import type { SurfelAttribute } from '../viewer/surfelAttributes.ts';
import type { Layers } from './corrosion.ts';
import { layerColours } from './layerColour.ts';
import { defaultPatinaOptions, runPatina, unitsPerMetre, type PatinaInputs, type PatinaOptions, type PatinaYear } from './patinaYears.ts';

const LAYERS: ReadonlyArray<readonly [keyof Layers, string]> = [
  ['oxide', 'Oxide'], ['green', 'Green patina'], ['carriedGreen', 'Green left by water'], ['soot', 'Soot'],
];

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
 * given keep their defaults; a rivulet is widened to one surfel spacing where
 * the cache is too coarse for the width asked for.
 */
export async function loadPatinaView(cache: Cache, flow: FlowView, given: Partial<PatinaOptions>): Promise<PatinaView> {
  const inputs = await loadPatinaInputs(cache);
  const { count, spacing, positions } = inputs;
  const options: PatinaOptions = { ...defaultPatinaOptions, ...given };
  const metresPerSpacing = spacing / unitsPerMetre(positions, count, options.realHeightMetres);
  if (options.rivuletWidthMetres < 2 * metresPerSpacing) {
    console.info(`patina: surfels are ${(1000 * metresPerSpacing).toFixed(1)} mm apart, more than half the ${(1000 * options.rivuletWidthMetres).toFixed(1)} mm rivulet width, so the number of tracks depends on the sampling`);
  }
  const run = () => runPatina({ ...inputs, graph: flow.current().graph }, options);
  let last = run();
  const attributes = new Map<string, SurfelAttribute>([
    ['patinaColour', { label: `Patina after ${options.years} years`, values: () => ({ values: layerColours(last.layers), mapping: { kind: 'colour' } }) }],
    ...LAYERS.map(([name, label]): [string, SurfelAttribute] => [`patina-${name}`, {
      label: `${label} after ${options.years} years, in µm`,
      values: () => ({ values: last.layers[name], mapping: linearMapping(last.layers[name]) }),
    }]),
    ['patinaFlow', {
      label: `Flow in separate rivulets, year ${options.years} (log)`,
      values: () => {
        const values = Float32Array.from(last.routed.accumulated);
        return { values, mapping: logMapping(values) };
      },
    }],
  ]);
  return { options, attributes, current: () => last, update() { last = run(); } };
}

/** Everything a yearly run needs from a cache, except the flow graph. */
export async function loadPatinaInputs(cache: Cache): Promise<Omit<PatinaInputs, 'graph'>> {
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
