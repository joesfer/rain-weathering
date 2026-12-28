import type { Cache } from '../cache/readCache.ts';
import type { FlowView } from '../flow/flowView.ts';
import { linearMapping, logMapping } from '../viewer/colourMapping.ts';
import type { Material, MaterialView } from '../viewer/materialView.ts';
import type { SurfelAttribute } from '../viewer/surfelAttributes.ts';
import { given, numberParam } from '../viewer/urlParams.ts';
import { loadWeatheringInputs, unitsPerMetre } from '../weathering/weatheringInputs.ts';
import { defaultCorrosionRates, type Layers } from './corrosion.ts';
import { layerColours } from './layerColour.ts';
import { defaultPatinaOptions, runPatina, type PatinaOptions } from './patinaYears.ts';

const LAYERS: ReadonlyArray<readonly [keyof Layers, string]> = [
  ['oxide', 'Oxide'], ['green', 'Green patina'], ['carriedGreen', 'Green left by water'], ['soot', 'Soot'],
];

/**
 * Runs the patina years over a cache's flow graph for the page.
 *
 * `patina=<years>` builds it up for that many whole years; `height` (real
 * height in metres), `width` (rivulet width in metres), `wander` (degrees),
 * `shift` (years for the rivulets to shift), `soot` (µm settling per year),
 * `uneven` (0 for even metal) and `seed` override the defaults. A rivulet is
 * widened to one surfel spacing where the cache is too coarse for its width.
 */
async function loadPatinaView(cache: Cache, flow: FlowView, params: URLSearchParams): Promise<MaterialView | null> {
  const years = Number(params.get('patina'));
  if (!(years > 0)) return null;
  const number = (name: string) => numberParam(params, name);
  const soot = number('soot');
  const options: PatinaOptions = {
    ...defaultPatinaOptions,
    ...given<Partial<PatinaOptions>>({
      years, realHeightMetres: number('height'), rivuletWidthMetres: number('width'), wanderDegrees: number('wander'),
      yearsToShift: number('shift'), unevenness: number('uneven'), seed: number('seed'),
      rates: soot === undefined ? undefined : { ...defaultCorrosionRates, soot },
    }),
  };
  console.info('patina options', options);
  const inputs = await loadWeatheringInputs(cache);
  const { count, spacing, positions } = inputs;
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
  return { attributes, initialAttribute: 'patinaColour', water: () => last, update() { last = run(); } };
}

export const metalPatina: Material = {
  param: 'patina', label: 'Metal patina', initialYears: defaultPatinaOptions.years, choices: [], load: loadPatinaView,
};
