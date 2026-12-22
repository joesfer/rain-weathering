import { SurfelFate, type FlowGraph } from '../flow/flowGraph.ts';
import { routeRain, type RoutedWater } from '../flow/routing.ts';
import { surfelsWithin } from '../surfels/surfelsWithin.ts';
import { carryDown } from './carry.ts';
import { bareMetal, corrodeOneYear, defaultCorrosionRates, sootSettling, washing, type CorrosionRates, type Layers } from './corrosion.ts';
import { prepareRivulets, smoothNoise } from './rivulets.ts';

/**
 * Patina that builds up over simulated years, starting from bare metal.
 *
 * Rain reaches a surfel in two ways: it lands there, or it runs down from
 * above in separate rivulets that leave the metal between them dry (see
 * `rivulets.ts`). Together they wash the surfel. Each year the washing grows
 * and cleans four layers on the metal (see `corrosion.ts`): brown oxide,
 * green patina, green left by water that carried copper, and soot. Their
 * colour comes from the stack (see `layerColour.ts`).
 *
 * Every few years the rivulets move a little, so old tracks fade beside new
 * ones. In between, the water is the same every year, so it is routed once
 * per move. It is the average over all wind directions: on the Buddha, drawing
 * one direction per year instead changes the washing by rain that lands by 4%
 * (median) after 60 years.
 *
 * Lengths in metres are converted with the model's real height, because
 * scans and models come in arbitrary units.
 */

export interface PatinaOptions {
  /** The real height of the model, in metres: its bounding box height maps to this. */
  realHeightMetres: number;
  /**
   * Width of a rivulet, in metres; 5 mm matches the tracks on the Osaka
   * statue. A rivulet is at least one surfel wide. The number of tracks stops
   * depending on the sampling once a rivulet spans two surfel spacings; at
   * one spacing the tilted wall scene shows about an eighth too few.
   */
  rivuletWidthMetres: number;
  /** Size of the bumps that make rivulets wander, in metres. */
  wanderLengthMetres: number;
  /** Largest angle a bump turns a rivulet away from downhill: more makes rivulets merge sooner. */
  wanderDegrees: number;
  /**
   * Years until the bumps that steer the rivulets are entirely different;
   * Infinity keeps the rivulets in place. Sooner means more, fainter tracks.
   */
  yearsToShift: number;
  years: number;
  /** Share of each year's rain that is wind-driven rather than calm. */
  windShare: number;
  /**
   * How uneven the metal is: 0 corrodes everywhere at the same rate; at the
   * default, nine tenths of the surface corrodes at between a quarter and two
   * and a half times the average rate.
   */
  unevenness: number;
  /** Size of the largest uneven patches, in metres. */
  patchMetres: number;
  /** Rain on open level ground in a year, in metres. Osaka gets 1.28. */
  rainMetresPerYear: number;
  /**
   * Copper that a fully washed surface loses to the water in a year, in g/m².
   * Measured on copper roofs: 1 to 2 across Europe (Odnevall Wallinder et al. 2007).
   */
  copperLossPerYear: number;
  rates: CorrosionRates;
  seed: number;
}

export const defaultPatinaOptions: PatinaOptions = {
  realHeightMetres: 1.8,
  rivuletWidthMetres: 0.005,
  wanderLengthMetres: 0.025,
  wanderDegrees: 25,
  yearsToShift: 120,
  years: 60,
  windShare: 0.5,
  unevenness: 0.85,
  patchMetres: 0.1,
  rainMetresPerYear: 1.28,
  copperLossPerYear: 1.5,
  rates: defaultCorrosionRates,
  seed: 1,
};

/** The rivulets move a little every this many years. */
const YEARS_PER_MOVE = 5;

/**
 * Water that stays behind and dries after rain, in metres of depth per year:
 * a film of 0.05 mm on open metal, and 2 mm where drops hang or water stands,
 * each left by 100 showers. Rough estimates.
 */
const FILM_DRYING = 0.005;
const HANGING_OR_STANDING_DRYING = 0.2;

/**
 * Thickness of green per unit of copper, in µm per g/m²: brochantite is 56%
 * copper by mass and weighs 3.97 g/cm³.
 */
const GREEN_PER_COPPER = 1 / (0.562 * 3.97);

export interface PatinaInputs {
  readonly count: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly areas: Float32Array;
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

/** The state after a year. The run keeps updating `layers`, so copy what must outlast the call. */
export interface PatinaYear {
  readonly year: number;
  readonly layers: Layers;
  /** Rain landing on each surfel per unit area, as a share of the rain on open level ground. */
  readonly landed: Float64Array;
  /** Water running past each surfel per unit rivulet width, as metres of open level ground whose rain it carries. */
  readonly runoff: Float64Array;
  /** The flow graph the water was routed over this year, with one target per surfel. */
  readonly graph: FlowGraph;
  /** The water routed over `graph`. */
  readonly routed: RoutedWater;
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

/**
 * Runs the patina for `options.years` years and calls `onYear` after each.
 * Returns the last year.
 */
export function runPatina(inputs: PatinaInputs, options: PatinaOptions = defaultPatinaOptions, onYear?: (year: PatinaYear) => void): PatinaYear {
  const { count, positions, normals, areas, spacing, skyVisibility } = inputs;
  if (!(options.years >= 1)) throw new Error(`patina needs at least 1 year, got ${options.years}`);
  if (!(options.yearsToShift > 0)) throw new Error(`the rivulets need a positive time to shift, got ${options.yearsToShift}`);
  const scale = unitsPerMetre(positions, count, options.realHeightMetres);
  const width = Math.max(options.rivuletWidthMetres * scale, spacing);
  const landed = meanRain(inputs, options.windShare);
  const rain = landed.map((perArea, i) => perArea * areas[i]);

  const gatherAt = prepareRivulets(inputs.graph, positions, normals, {
    width, wanderLength: options.wanderLengthMetres * scale, wanderDegrees: options.wanderDegrees, seed: options.seed,
  });
  const underRivulet = surfelsWithin(positions, normals, count, width / 2);

  const settling = new Float32Array(count);
  for (let i = 0; i < count; i++) settling[i] = sootSettling(skyVisibility[i], normals[3 * i + 1]);
  const unevenness = unevenMetal(positions, areas, count, options.unevenness, options.patchMetres * scale, options.seed);

  /** The water, and what it does to the metal, once the rivulets have shifted for `years`. */
  const waterAfter = (years: number) => {
    const graph = gatherAt(rain, years / options.yearsToShift);
    const routed = routeRain(graph, rain);
    const runoff = new Float64Array(count);
    const washed = new Float32Array(count);
    const source = new Float64Array(count);
    const drying = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      // A rivulet wets every surfel within half its width.
      let most = 0;
      for (let k = underRivulet.offsets[i]; k < underRivulet.offsets[i + 1]; k++) most = Math.max(most, routed.accumulated[underRivulet.indices[k]]);
      runoff[i] = most / width / scale;
      washed[i] = washing(landed[i], runoff[i]);
      source[i] = options.copperLossPerYear * Math.min(1, washed[i]) * areas[i];
      const hangsOrStands = graph.fate[i] === SurfelFate.drip || graph.fate[i] === SurfelFate.dripOffMesh || graph.pond[i] >= 0;
      drying[i] = (areas[i] * (hangsOrStands ? HANGING_OR_STANDING_DRYING : FILM_DRYING)) / options.rainMetresPerYear;
    }
    const { left } = carryDown(graph, rain, source, drying);
    const carriedGreen = Float32Array.from(left, (copper, i) => (copper / areas[i]) * GREEN_PER_COPPER);
    return { graph, routed, runoff, conditions: { washing: washed, settling, unevenness, carriedGreen } };
  };

  const layers = bareMetal(count);
  let water = waterAfter(0);
  let last!: PatinaYear;
  for (let year = 1; year <= options.years; year++) {
    if (year > 1 && (year - 1) % YEARS_PER_MOVE === 0 && options.yearsToShift !== Infinity) water = waterAfter(year - 1);
    corrodeOneYear(layers, water.conditions, options.rates);
    last = { year, layers, landed, runoff: water.runoff, graph: water.graph, routed: water.routed };
    onYear?.(last);
  }
  return last;
}

/** Rain landing on each surfel per unit area: calm rain, and wind-driven rain averaged over its directions. */
export function meanRain({ count, calmRain, windRain, directions = 0 }: PatinaInputs, windShare: number): Float64Array {
  const landed = Float64Array.from(calmRain);
  if (windRain === undefined || directions === 0) return landed;
  for (let i = 0; i < count; i++) {
    let wind = 0;
    for (let d = 0; d < directions; d++) wind += windRain[i * directions + d];
    landed[i] = (1 - windShare) * calmRain[i] + (windShare * wind) / directions;
  }
  return landed;
}

const PATCH_SIZES = 5;

/**
 * How fast each surfel's metal corrodes compared with the average, which is
 * 1: smooth noise at `largest` and at four sizes, each half the one before,
 * for the casting, tooling and handling that make real bronze uneven.
 */
function unevenMetal(positions: Float32Array, areas: Float32Array, count: number, strength: number, largest: number, seed: number): Float32Array {
  const rate = new Float32Array(count);
  let sum = 0, total = 0;
  for (let i = 0; i < count; i++) {
    let noise = 0;
    for (let s = 0; s < PATCH_SIZES; s++) {
      const size = largest / 2 ** s;
      noise += smoothNoise(positions[3 * i] / size, positions[3 * i + 1] / size, positions[3 * i + 2] / size, seed + 90 + s);
    }
    rate[i] = Math.exp(strength * noise);
    sum += rate[i] * areas[i];
    total += areas[i];
  }
  for (let i = 0; i < count; i++) rate[i] *= total / sum;
  return rate;
}
