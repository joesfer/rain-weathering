import type { Cache } from '../cache/readCache.ts';
import type { FlowView } from '../flow/flowView.ts';
import { linearMapping } from '../viewer/colourMapping.ts';
import type { Material, MaterialView } from '../viewer/materialView.ts';
import type { StoneSurface } from '../viewer/stonePass.ts';
import type { SurfelAttribute } from '../viewer/surfelAttributes.ts';
import { given, numberParam, pick } from '../viewer/urlParams.ts';
import { loadWeatheringInputs } from '../weathering/weatheringInputs.ts';
import { defaultStoneOptions, stoneLook, weatherStone, type ForestStone, type StoneOptions } from './forestStone.ts';
import { shades, type ShadeName } from './site.ts';

const DEFAULT_SHADE: ShadeName = 'half';

/**
 * Grows a forest stone over a cache's flow graph for the page.
 *
 * `stone=<years>` grows moss and lichen for that many whole years; `shade`
 * (`half`, `damp` or `open`), `height` (real height in metres) and `seed`
 * override the defaults.
 */
async function loadStoneView(cache: Cache, flow: FlowView, params: URLSearchParams): Promise<MaterialView | null> {
  const years = Math.round(Number(params.get('stone')));
  if (!(years > 0)) return null;
  const options: StoneOptions = {
    ...defaultStoneOptions,
    ...given<Partial<StoneOptions>>({
      years, shade: shades[pick(params.get('shade'), Object.keys(shades) as ShadeName[], DEFAULT_SHADE)],
      realHeightMetres: numberParam(params, 'height'), seed: numberParam(params, 'seed'),
    }),
  };
  console.info('forest stone options', options);
  const inputs = await loadWeatheringInputs(cache);
  let stone: ForestStone;
  let surface: StoneSurface;
  const update = () => {
    stone = weatherStone({ ...inputs, graph: flow.current().graph }, options);
    surface = { look: stoneLook(stone), moss: stone.moss, unitsPerMetre: stone.site.scale };
  };
  update();
  const scalar = (label: string, values: () => Float32Array): SurfelAttribute => ({
    label, values: () => ({ values: values(), mapping: linearMapping(values()) }),
  });
  const after = `after ${options.years} years`;
  return {
    initialAttribute: 'stone',
    surface: { attribute: 'stone', current: () => surface },
    update,
    attributes: new Map([
      // The stone itself is drawn by its own pass; the surfel and debug views show its moss.
      ['stone', scalar(`Forest stone ${after}`, () => stone.moss)],
      ['stone-moss', scalar(`Moss ${after}, in mm`, () => stone.moss)],
      ['stone-lichen', scalar(`Age of the lichen ${after}, in years`, () => stone.lichenAge.map((age) => Math.max(0, age)))],
      ['stone-film', scalar(`Film of algae and dirt ${after}`, () => stone.film)],
      ['stone-powder', scalar(`Powdery lichen ${after}`, () => stone.powder)],
      ['stone-grit', scalar(`Stone lost as grains ${after}, in mm`, () => stone.grit)],
      ['stone-damp', scalar('Share of the time damp', () => stone.site.damp)],
    ]),
  };
}

export const forestStone: Material = {
  param: 'stone', label: 'Forest stone', initialYears: defaultStoneOptions.years,
  choices: [{
    param: 'shade', label: 'Shade', initial: DEFAULT_SHADE,
    choices: [{ value: 'half', label: 'Half shade' }, { value: 'damp', label: 'Damp shade' }, { value: 'open', label: 'Open' }] satisfies { value: ShadeName; label: string }[],
  }],
  load: loadStoneView,
};
