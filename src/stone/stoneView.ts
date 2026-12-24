import type { Cache } from '../cache/readCache.ts';
import type { FlowView } from '../flow/flowView.ts';
import { linearMapping } from '../viewer/colourMapping.ts';
import type { StoneSurface } from '../viewer/stonePass.ts';
import type { SurfelAttribute } from '../viewer/surfelAttributes.ts';
import { loadWeatheringInputs } from '../weathering/weatheringInputs.ts';
import { defaultStoneOptions, stoneLook, weatherStone, type ForestStone, type StoneOptions } from './forestStone.ts';

export interface StoneView {
  readonly options: StoneOptions;
  /** The stone as the page draws it, new after each update. */
  surface(): StoneSurface;
  /** Grows the stone again over the flow view's current graph, after a routing or drip change. */
  update(): void;
  readonly attributes: ReadonlyMap<string, SurfelAttribute>;
}

/** Grows a forest stone over a cache's flow graph for the page. Options not given keep their defaults. */
export async function loadStoneView(cache: Cache, flow: FlowView, given: Partial<StoneOptions>): Promise<StoneView> {
  const inputs = await loadWeatheringInputs(cache);
  const options: StoneOptions = { ...defaultStoneOptions, ...given };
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
    options,
    surface: () => surface,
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
