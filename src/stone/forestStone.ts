import { smoothstep } from '../noise.ts';
import { createRandom } from '../random.ts';
import type { WeatheringInputs } from '../weathering/weatheringInputs.ts';
import { growLichen, lichenKinds } from './lichen.ts';
import { growMoss } from './moss.ts';
import { averageOver, shades, surveySite, type Shade, type Site } from './site.ts';

/**
 * A stone left standing in a damp forest: moss, lichen, and the weathering of
 * the stone between them.
 *
 * The reference is about 1,200 stone figures at Otagi Nenbutsu-ji in Kyoto,
 * carved from 1981 over about ten years, in photos taken from 2007 to 2023.
 * Spreading speeds come from measurements where there are any. The rest
 * (dampness limits, amounts, colours) is set by eye against those photos.
 *
 * Weathering, from the stone outwards:
 * - Grit: damp stone loses grains, so its surface pits.
 * - Film: algae and dirt turn pale stone grey-brown in blotches, darker where
 *   rain lands, green where it stays wettest. It has to start again where a
 *   clump of moss came loose, which leaves a clean pale patch for a while.
 * - Powdery lichen: a pale crust with no clear edge, on stone out of the rain.
 *   Such lichens (Lepraria) grow "frequently on surfaces sheltered from direct
 *   rain", often shaded and humid (British Lichen Society, Stereocaulaceae).
 *   They repel water and live mostly on vapour (Hamlett et al. 2011).
 * - Orange algae: shaded stone that is damp but not soaked, mostly beside
 *   moss. At Angkor, orange algae are the first to cover shaded stone.
 * - Dirt in the hollows.
 */
export interface StoneOptions {
  /** The real height of the model, in metres. */
  realHeightMetres: number;
  years: number;
  shade: Shade;
  seed: number;
}

export const defaultStoneOptions: StoneOptions = { realHeightMetres: 1.8, years: 40, shade: shades.half, seed: 1 };

export interface ForestStone {
  readonly site: Site;
  /** Thickness of the moss, in mm. */
  readonly moss: Float32Array;
  /** Years the lichen has been there; `NO_LICHEN` where there is none. */
  readonly lichenAge: Float32Array;
  /** Index into `lichenKinds`, or -1. */
  readonly lichenKind: Int8Array;
  /** How far the film of algae and dirt has come, 0 to 1. */
  readonly film: Float32Array;
  /** How much powdery lichen there is, 0 to 1. */
  readonly powder: Float32Array;
  /** Depth of stone lost as grains, in mm. */
  readonly grit: Float32Array;
  /** How clean the stone is after a clump of moss came loose: 1 at first, fading to 0. */
  readonly clean: Float32Array;
  /** Average thickness of the moss within 2 cm, in mm. */
  readonly mossNearby: Float32Array;
}

/** Stands for no lichen; below 0, so that crusts fade out smoothly between surfels. */
export const NO_LICHEN = -6;

/** Keeps the moss's random numbers apart from the lichen's. */
const MOSS_SEED = 0x5bd1e995;

/** Grains lost from stone that is always damp, in mm per year. A guess. */
const GRIT_PER_YEAR = 0.03;
/** Share of the way to its final level that the film goes each year. */
const FILM_PER_YEAR = 0.12;
/** Years in which powdery lichen gets about two thirds of the way to its final level. A guess: no measured speed was found. */
const POWDER_YEARS = 20;
/** Years over which clean stone turns back. */
const CLEAN_YEARS = 12;
/** Years before lichen shows again on stone that moss has left. */
const LICHEN_RETURNS = 10;

export function weatherStone(inputs: WeatheringInputs, options: StoneOptions = defaultStoneOptions): ForestStone {
  const { years } = options;
  if (!(years >= 1)) throw new Error(`a forest stone needs at least 1 year, got ${years}`);
  const site = surveySite(inputs, options.realHeightMetres, options.shade);
  const { count } = site;
  // Lichen and moss each draw their own random numbers, in the order of the
  // years, so a longer run continues a shorter one instead of replacing it.
  const lichenRandom = createRandom(options.seed), mossRandom = createRandom(options.seed + MOSS_SEED);
  const lichen = growLichen(site, years, pickByArea(site.areas, lichenRandom), lichenRandom);
  const { thickness: moss, cleared } = growMoss(site, years, pickByArea(site.areas, mossRandom), mossRandom);

  const lichenAge = new Float32Array(count);
  const film = new Float32Array(count);
  const powder = new Float32Array(count);
  const grit = new Float32Array(count);
  const clean = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const sinceCleared = years - cleared[i];
    lichenAge[i] = Math.max(NO_LICHEN, Math.min(years - lichen.arrival[i], sinceCleared - LICHEN_RETURNS));
    const settled = smoothstep(0.22, 0.7, site.damp[i]) * smoothstep(0.01, 0.1, site.light[i]);
    film[i] = settled * (1 - Math.exp(-FILM_PER_YEAR * (1 + 0.6 * site.noise(i, 0.06, 21)) * Math.min(years, sinceCleared)));
    powder[i] = powderSuits(site, i) * (1 - Math.exp(-Math.min(years, sinceCleared) / POWDER_YEARS));
    grit[i] = GRIT_PER_YEAR * years * site.damp[i] * (0.35 + 0.65 * smoothstep(0, 8, site.supply[i])) * (1 + 0.5 * site.noise(i, 0.08, 70));
    clean[i] = Math.exp(-((sinceCleared / CLEAN_YEARS) ** 2));
  }
  return { site, moss, lichenAge, lichenKind: lichen.kind, film, powder, grit, clean, mossNearby: averageOver(moss, site.areas, site.wide) };
}

/** How well powdery lichen does on a surfel, 0 to 1: out of the rain, with some light, and not soaked. */
export function powderSuits(site: Site, i: number): number {
  return (1 - smoothstep(0.1, 0.36, site.landed[i])) * smoothstep(0.06, 0.25, site.light[i]) * (1 - smoothstep(0.6, 0.8, site.damp[i]));
}

/** Values per surfel in `stoneLook`: four `vec4f`, of which the last three values are spare. */
export const LOOK_COMPONENTS = 16;

/**
 * What the display needs at each surfel, so that it only adds the detail
 * finer than the surfels: moss, film, landed rain, dampness; orange, hollow,
 * grit, clean; lichen age, paleness, warmth, light; powdery lichen.
 */
export function stoneLook(stone: ForestStone): Float32Array {
  const { site } = stone;
  const look = new Float32Array(LOOK_COMPONENTS * site.count);
  for (let i = 0; i < site.count; i++) {
    const kind = lichenKinds[stone.lichenKind[i]];
    const damp = site.damp[i];
    const orange = 1.5 * smoothstep(0.5, 6, stone.mossNearby[i]) + 0.5 * smoothstep(0.33, 0.5, damp)
      - 1.3 * smoothstep(0.7, 0.9, damp) - 1.1 * smoothstep(0.45, 0.75, site.light[i]);
    look.set([
      stone.moss[i], stone.film[i], site.landed[i], damp,
      orange, site.hollow[i], stone.grit[i], stone.clean[i],
      stone.lichenAge[i], kind?.pale ?? 0.6, kind?.warm ?? 0, site.light[i],
      stone.powder[i],
    ], LOOK_COMPONENTS * i);
  }
  return look;
}

/** Picks surfels at random, each as often as its area. */
function pickByArea(areas: Float32Array, random: () => number): () => number {
  const upTo = new Float64Array(areas.length);
  let total = 0;
  for (let i = 0; i < areas.length; i++) upTo[i] = total += areas[i];
  return () => {
    const target = random() * total;
    let low = 0, high = areas.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (upTo[middle] < target) low = middle + 1;
      else high = middle;
    }
    return low;
  };
}
