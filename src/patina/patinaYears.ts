import type { FlowGraph } from '../flow/flowGraph.ts';
import { routeRain, type RoutedWater } from '../flow/routing.ts';
import { createRandom } from '../random.ts';
import { buildGrid } from '../surfels/spatialGrid.ts';
import { normalsAgree } from '../surfels/surfels.ts';

/**
 * Stateful surfels: patina that changes over simulated years and feeds back
 * on where the water runs.
 *
 * Each surfel stores two values between 0 and 1:
 * - wettability: how readily water spreads onto it. Old green patina wets
 *   better than bare or brown copper (contact angles of 33-43° against
 *   91-105°, Hedberg et al. 2014), so surfels that keep being washed draw
 *   a little more of their uphill neighbours' water next year.
 * - colour: how mature (green) the patina looks, which is what gets
 *   rendered. Whether a concentrated rivulet greens or darkens the surface is
 *   not settled, so it is a switch (`streakPolarity`).
 *
 * Each year draws one wind direction, routes that year's rain over the flow
 * graph with every surfel's split biased towards its more wettable
 * neighbours, and moves both values towards targets set by that year's
 * washing.
 *
 * Every length that is not a multiple of the surfel spacing is in metres,
 * converted with the model's real height, because scans and models come in
 * arbitrary units.
 */

export interface PatinaOptions {
  /** The real height of the model, in metres: its bounding box height maps to this. */
  realHeightMetres: number;
  /**
   * Width of a rivulet, in metres. Wettability and washing are averaged over
   * it before they steer the water, so streaks cannot be narrower than it.
   * It must span at least about 4 surfel spacings: on the tilted wall scene
   * the streak count holds between 1 cm and 0.5 cm spacing with a 4 cm width,
   * but at 2 spacings per width the streaks follow the sampling instead.
   */
  rivuletWidthMetres: number;
  /**
   * How far a streak competes with its neighbours for water, in rivulet
   * widths: washing is judged against its average over this radius. Its
   * kernel holds every same-side surfel within the radius, so it dominates
   * memory and set-up time at fine spacings (about 20 s for 137k surfels
   * at 16 spacings).
   */
  competitionRadiusInWidths: number;
  years: number;
  /** How strongly wettability steers the water; 0 routes as without patina. */
  feedback: number;
  /** Share of the way each value moves towards its target in a year. */
  rate: number;
  /** Share of each year's rain that is wind-driven rather than calm. */
  windShare: number;
  seed: number;
  /** Whether a surfel carrying more water than its surroundings turns dark or green. */
  streakPolarity: 'dark' | 'green';
}

export const defaultPatinaOptions: PatinaOptions = {
  realHeightMetres: 1.8,
  rivuletWidthMetres: 0.005,
  competitionRadiusInWidths: 4,
  years: 30,
  feedback: 2,
  rate: 0.3,
  windShare: 0.5,
  seed: 1,
  streakPolarity: 'dark',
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
  /** Water passing each surfel per unit width, this year. */
  readonly washing: Float64Array;
  readonly wettability: Float32Array;
  readonly colour: Float32Array;
  /** The flow graph this year's water was routed over, with its biased shares. */
  readonly graph: FlowGraph;
  /** This year's water routed over `graph`. */
  readonly routed: RoutedWater;
}

/** Averages over the surfels within a radius on the same side, Gaussian weighted. */
export interface SurfelKernel {
  readonly offsets: Uint32Array;
  readonly indices: Uint32Array;
  readonly weights: Float32Array;
}

export function buildKernel(positions: Float32Array, normals: Float32Array, count: number, radius: number): SurfelKernel {
  const grid = buildGrid(radius, positions, count);
  const offsets = new Uint32Array(count + 1);
  const indices: number[] = [];
  const weights: number[] = [];
  const r2 = radius * radius;
  const inv = 1 / (2 * (radius / 2) ** 2);
  for (let i = 0; i < count; i++) {
    const x = positions[3 * i], y = positions[3 * i + 1], z = positions[3 * i + 2];
    let sum = 0;
    const start = indices.length;
    grid.forEachNear(x, y, z, (j) => {
      const dx = positions[3 * j] - x, dy = positions[3 * j + 1] - y, dz = positions[3 * j + 2] - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2 || !normalsAgree(normals, i, normals, j)) return;
      const w = Math.exp(-d2 * inv);
      indices.push(j);
      weights.push(w);
      sum += w;
    });
    for (let k = start; k < weights.length; k++) weights[k] /= sum;
    offsets[i + 1] = indices.length;
  }
  return { offsets, indices: Uint32Array.from(indices), weights: Float32Array.from(weights) };
}

export function applyKernel(kernel: SurfelKernel, values: ArrayLike<number>, out: Float64Array): Float64Array {
  const { offsets, indices, weights } = kernel;
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let k = offsets[i]; k < offsets[i + 1]; k++) s += weights[k] * values[indices[k]];
    out[i] = s;
  }
  return out;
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
 * Runs the patina for `options.years` + 1 years, starting from bare metal,
 * and calls `onYear` after each. Year 0 is routed with no patina yet.
 * Returns the last year.
 */
export function runPatina(inputs: PatinaInputs, options: PatinaOptions = defaultPatinaOptions, onYear?: (year: PatinaYear) => void): PatinaYear {
  const { count, positions, normals, areas, spacing, graph, calmRain, windRain, directions = 0 } = inputs;
  const scale = unitsPerMetre(positions, count, options.realHeightMetres);
  const width = options.rivuletWidthMetres * scale;
  const rivulet = buildKernel(positions, normals, count, Math.max(width, spacing));
  const competition = buildKernel(positions, normals, count, Math.max(options.competitionRadiusInWidths * width, 2 * spacing));
  const random = createRandom(options.seed);

  const wettability = new Float32Array(count);
  const colour = new Float32Array(count);
  const smoothWet = new Float64Array(count);
  const smoothWash = new Float64Array(count);
  const reference = new Float64Array(count);
  const rain = new Float64Array(count);
  const fractions = new Float64Array(graph.fractions.length);
  const biased: FlowGraph = { ...graph, fractions };
  let last!: PatinaYear;

  for (let year = 0; year <= options.years; year++) {
    const direction = windRain && directions > 0 && options.windShare > 0 ? Math.min(directions - 1, Math.floor(random() * directions)) : -1;
    for (let i = 0; i < count; i++) {
      const wind = direction >= 0 ? windRain![i * directions + direction] : 0;
      rain[i] = areas[i] * ((direction >= 0 ? 1 - options.windShare : 1) * calmRain[i] + (direction >= 0 ? options.windShare * wind : 0));
    }

    applyKernel(rivulet, wettability, smoothWet);
    biasFractions(graph, positions, smoothWet, options.feedback, Math.max(width, spacing), fractions);
    const routed = routeRain(biased, rain);
    const washing = new Float64Array(count);
    for (let i = 0; i < count; i++) washing[i] = routed.accumulated[i] / spacing;

    applyKernel(rivulet, washing, smoothWash);
    applyKernel(competition, smoothWash, reference);
    for (let i = 0; i < count; i++) {
      // Reached by water: at least the rain on one rivulet width of surface
      // passes, averaged over a rivulet width so it does not depend on spacing.
      const reached = Math.min(1, smoothWash[i] / Math.max(width, spacing));
      const relative = reference[i] > 0 ? smoothWash[i] / reference[i] : 0;
      const wetTarget = Math.min(relative, 2) / 2;
      const streak = Math.max(0, Math.min(1, relative - 1));
      const colourTarget = options.streakPolarity === 'dark' ? reached * (1 - streak) : reached * Math.min(1, 0.5 + 0.5 * streak);
      wettability[i] += options.rate * (wetTarget - wettability[i]);
      colour[i] += options.rate * (colourTarget - colour[i]);
    }
    last = { year, direction, washing, wettability: wettability.slice(), colour: colour.slice(), graph: { ...graph, fractions: fractions.slice() }, routed };
    onYear?.(last);
  }
  return last;
}

/**
 * Shifts each surfel's split towards its more wettable targets. Share k
 * becomes proportional to its unbiased share times
 * exp(feedback * slope_k * width), where slope_k is how fast the averaged
 * wettability rises from the surfel to target k per unit distance. Using the
 * slope rather than the plain difference keeps the sideways pull per unit
 * length of travel the same at any surfel spacing. Edges and sweep order stay
 * the same, so water is still conserved.
 */
export function biasFractions(graph: FlowGraph, positions: Float32Array, wettability: ArrayLike<number>, feedback: number, width: number, out: Float64Array): void {
  const { offsets, targets, fractions } = graph;
  const count = offsets.length - 1;
  for (let i = 0; i < count; i++) {
    const a = offsets[i], b = offsets[i + 1];
    if (b - a < 2 || feedback === 0) {
      for (let k = a; k < b; k++) out[k] = fractions[k];
      continue;
    }
    let sum = 0;
    for (let k = a; k < b; k++) {
      const j = targets[k];
      const d = Math.hypot(positions[3 * j] - positions[3 * i], positions[3 * j + 1] - positions[3 * i + 1], positions[3 * j + 2] - positions[3 * i + 2]);
      const slope = (wettability[j] - wettability[i]) / Math.max(d, 1e-12);
      sum += out[k] = fractions[k] * Math.exp(Math.min(50, feedback * slope * width));
    }
    for (let k = a; k < b; k++) out[k] /= sum;
  }
}
