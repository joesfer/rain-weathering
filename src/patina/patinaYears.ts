import type { FlowGraph } from '../flow/flowGraph.ts';
import { routeRain, type RoutedWater } from '../flow/routing.ts';
import { createRandom } from '../random.ts';
import { buildGrid } from '../surfels/spatialGrid.ts';
import { normalsAgree } from '../surfels/surfels.ts';
import { gatherIntoRivulets } from './rivulets.ts';

/**
 * Patina that builds up over simulated years.
 *
 * Rain reaches a surfel in two ways, and either one turns it green:
 * - it lands there, which wets the surface evenly;
 * - it runs down from above, in separate rivulets that leave the metal
 *   between them dry (see `rivulets.ts`).
 * Surfels that neither reaches stay dark. Rain-washed copper alloy grows
 * green brochantite while sheltered metal stays dark, and on the Osaka
 * statue rivulets draw thin pale tracks down the dark, sheltered parts.
 *
 * Each surfel stores three values: the mean rain landing on it and the mean
 * water running over it, both over the years so far, and its colour, from 0
 * (dark) to 1 (green). Each year draws one wind direction, routes that
 * year's rain, updates the means, and moves the colour towards what they
 * call for. Rivulets keep their tracks from year to year.
 *
 * The colour is a stand-in until corrosion of the metal itself is simulated.
 * It clips: any surfel that landed rain alone turns fully green looks the
 * same, so rivulets crossing rained-on metal do not show in it. Judge the
 * water by `runoff`, not by the colour.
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
   * Rain landing per unit area, as a share of the rain on level open ground,
   * below which a surfel stays dark and above which it turns fully green.
   * Set by eye against the Osaka photo.
   */
  landedRange: readonly [number, number];
  /**
   * The same for running water, as metres of open level ground whose rain
   * the rivulet carries per metre of its width. Also set by eye.
   */
  runoffRangeMetres: readonly [number, number];
  years: number;
  /** Share of the way the colour moves towards its target in a year. */
  rate: number;
  /** Share of each year's rain that is wind-driven rather than calm. */
  windShare: number;
  seed: number;
}

export const defaultPatinaOptions: PatinaOptions = {
  realHeightMetres: 1.8,
  rivuletWidthMetres: 0.005,
  wanderLengthMetres: 0.025,
  wanderDegrees: 25,
  landedRange: [0.03, 0.25],
  runoffRangeMetres: [0.01, 0.04],
  years: 30,
  rate: 0.1,
  windShare: 0.5,
  seed: 1,
};

export interface PatinaInputs {
  readonly count: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly areas: Float32Array;
  readonly spacing: number;
  readonly graph: FlowGraph;
  /** Calm rain per unit area per unit intensity, one per surfel. */
  readonly calmRain: ArrayLike<number>;
  /** Wind-driven rain per unit area, `directions` values per surfel, surfel after surfel. */
  readonly windRain?: ArrayLike<number>;
  readonly directions?: number;
}

export interface PatinaYear {
  readonly year: number;
  /** The wind direction drawn for this year, or -1 for calm rain only. */
  readonly direction: number;
  /** Rain landing on each surfel per unit area, averaged over the years so far. */
  readonly landed: Float64Array;
  /** Water running over each surfel per unit rivulet width, in model units, averaged the same way. */
  readonly runoff: Float64Array;
  readonly colour: Float32Array;
  /** The flow graph the water was routed over, with one target per surfel. */
  readonly graph: FlowGraph;
  /** This year's water routed over `graph`. */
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
 * Runs the patina for `options.years` years, starting from bare metal, and
 * calls `onYear` after each. Returns the last year.
 */
export function runPatina(inputs: PatinaInputs, options: PatinaOptions = defaultPatinaOptions, onYear?: (year: PatinaYear) => void): PatinaYear {
  const { count, positions, normals, areas, spacing, calmRain, windRain, directions = 0 } = inputs;
  if (!(options.years >= 1)) throw new Error(`patina needs at least 1 year, got ${options.years}`);
  const scale = unitsPerMetre(positions, count, options.realHeightMetres);
  const width = Math.max(options.rivuletWidthMetres * scale, spacing);
  const windy = windRain !== undefined && directions > 0 && options.windShare > 0;
  const calmShare = windy ? 1 - options.windShare : 1;

  // The tracks follow the rain averaged over every wind direction.
  const rain = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let wind = 0;
    if (windy) for (let d = 0; d < directions; d++) wind += windRain[i * directions + d];
    rain[i] = areas[i] * (calmShare * calmRain[i] + (windy ? (options.windShare * wind) / directions : 0));
  }
  const graph = gatherIntoRivulets(inputs.graph, positions, normals, rain, {
    width, wanderLength: options.wanderLengthMetres * scale, wanderDegrees: options.wanderDegrees, seed: options.seed,
  });
  const footprint = surfelsWithin(positions, normals, count, width / 2);

  const random = createRandom(options.seed);
  const landed = new Float64Array(count);
  const runoff = new Float64Array(count);
  const colour = new Float32Array(count);
  const [dryLanded, fullLanded] = options.landedRange;
  const dryRunoff = options.runoffRangeMetres[0] * scale, fullRunoff = options.runoffRangeMetres[1] * scale;
  let last!: PatinaYear;

  for (let year = 1; year <= options.years; year++) {
    const direction = windy ? Math.min(directions - 1, Math.floor(random() * directions)) : -1;
    for (let i = 0; i < count; i++) {
      const perArea = calmShare * calmRain[i] + (windy ? options.windShare * windRain[i * directions + direction] : 0);
      rain[i] = areas[i] * perArea;
      landed[i] += (perArea - landed[i]) / year;
    }
    const routed = routeRain(graph, rain);
    for (let i = 0; i < count; i++) runoff[i] += (routed.accumulated[i] / width - runoff[i]) / year;

    for (let i = 0; i < count; i++) {
      // A rivulet wets every surfel within half its width.
      let reaching = 0;
      for (let k = footprint.offsets[i]; k < footprint.offsets[i + 1]; k++) reaching = Math.max(reaching, runoff[footprint.indices[k]]);
      const target = Math.max(ramp(landed[i], dryLanded, fullLanded), ramp(reaching, dryRunoff, fullRunoff));
      colour[i] += options.rate * (target - colour[i]);
    }
    last = { year, direction, landed: landed.slice(), runoff: runoff.slice(), colour: colour.slice(), graph, routed };
    onYear?.(last);
  }
  return last;
}

/** 0 at `low` and below, 1 at `high` and above, smooth in between. */
function ramp(value: number, low: number, high: number): number {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** For every surfel, itself and the surfels on its own side within `radius`. */
function surfelsWithin(positions: Float32Array, normals: Float32Array, count: number, radius: number): { offsets: Uint32Array; indices: Uint32Array } {
  const grid = buildGrid(radius, positions, count);
  const offsets = new Uint32Array(count + 1);
  const indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = positions[3 * i], y = positions[3 * i + 1], z = positions[3 * i + 2];
    grid.forEachNear(x, y, z, (j) => {
      const dx = positions[3 * j] - x, dy = positions[3 * j + 1] - y, dz = positions[3 * j + 2] - z;
      if (dx * dx + dy * dy + dz * dz <= radius * radius && normalsAgree(normals, i, normals, j)) indices.push(j);
    });
    offsets[i + 1] = indices.length;
  }
  return { offsets, indices: Uint32Array.from(indices) };
}
