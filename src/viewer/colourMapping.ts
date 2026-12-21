/**
 * How a per-surfel quantity's values become colours. The page interpolates
 * values and maps them to colour afterwards, so a mapping must work on any
 * value, not just the surfels' own.
 *
 * Scalars use the viridis ramp: perceptually even, and readable by people
 * with colour-blindness.
 */

export type Rgb = readonly [number, number, number];

export type ColourMapping =
  /** One value per surfel, from `low` (ramp start) to `high` (ramp end), clamped. */
  | { readonly kind: 'linear'; readonly low: number; readonly high: number }
  /**
   * One non-negative value per surfel on a log scale: 10^`top` maps to the
   * ramp's end, anything `decades` powers of ten below it, or zero, to its start.
   */
  | { readonly kind: 'log'; readonly top: number; readonly decades: number }
  /** A unit vector per surfel (three values), each component mapped from [-1, 1] to [0, 1]. */
  | { readonly kind: 'direction' }
  /** A linear RGB colour per surfel (three values), shown as it is. */
  | { readonly kind: 'colour' }
  /** A category index per surfel, coloured from `categories`. */
  | { readonly kind: 'categorical'; readonly categories: ReadonlyArray<{ readonly label: string; readonly colour: Rgb }> };

/** A quantity's values, as the page receives them, and how to colour them. */
export interface MappedValues {
  /** `valueComponents(mapping)` values per surfel. */
  readonly values: Float32Array;
  readonly mapping: ColourMapping;
}

export const VIRIDIS_STOPS: ReadonlyArray<Rgb> = [
  [0.267, 0.005, 0.329],
  [0.231, 0.322, 0.545],
  [0.129, 0.569, 0.549],
  [0.369, 0.788, 0.384],
  [0.993, 0.906, 0.144],
];

/** The most categories a mapping may have; the GPU passes hold this many colours. */
export const MAX_CATEGORIES = 4;

/** Values per surfel under `mapping`. */
export function valueComponents(mapping: ColourMapping): 1 | 3 {
  return mapping.kind === 'direction' || mapping.kind === 'colour' ? 3 : 1;
}

/** Spans the ramp from the smallest value to the largest. */
export function linearMapping(values: ArrayLike<number>): ColourMapping {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < values.length; i++) {
    low = Math.min(low, values[i]);
    high = Math.max(high, values[i]);
  }
  if (!(high > low)) high = low + 1;
  return { kind: 'linear', low, high };
}

/** Puts the largest value at the ramp's end, `decades` powers of ten above its start. */
export function logMapping(values: ArrayLike<number>, decades = 6): ColourMapping {
  let max = 0;
  for (let i = 0; i < values.length; i++) max = Math.max(max, values[i]);
  return { kind: 'log', top: Math.log10(max > 0 ? max : 1), decades };
}

export const directionMapping: ColourMapping = { kind: 'direction' };

/** A linear colour channel as the display expects it (sRGB), clamped to [0, 1]. */
export function toDisplay(linear: number): number {
  const x = Math.min(1, Math.max(0, linear));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
}

/** Writes the viridis colour for `t` in [0, 1] into `out` at `offset`, clamping `t`. */
export function viridis(t: number, out: Float32Array, offset: number): void {
  const x = Math.min(1, Math.max(0, t)) * (VIRIDIS_STOPS.length - 1);
  const i = Math.min(VIRIDIS_STOPS.length - 2, Math.floor(x));
  const f = x - i;
  const a = VIRIDIS_STOPS[i];
  const b = VIRIDIS_STOPS[i + 1];
  for (let k = 0; k < 3; k++) out[offset + k] = a[k] + f * (b[k] - a[k]);
}

export function viridisColour(t: number): Rgb {
  const out = new Float32Array(3);
  viridis(t, out, 0);
  return [out[0], out[1], out[2]];
}

/**
 * Writes the colour of element `index` of `values` (laid out as the mapping
 * expects) into `out` at `offset`.
 */
export function mapColour(mapping: ColourMapping, values: ArrayLike<number>, index: number, out: Float32Array, offset: number): void {
  switch (mapping.kind) {
    case 'linear':
      viridis((values[index] - mapping.low) / (mapping.high - mapping.low), out, offset);
      return;
    case 'log': {
      const v = values[index];
      viridis(v > 0 ? 1 + (Math.log10(v) - mapping.top) / mapping.decades : 0, out, offset);
      return;
    }
    case 'direction': {
      const x = values[3 * index], y = values[3 * index + 1], z = values[3 * index + 2];
      const length = Math.hypot(x, y, z) || 1;
      out[offset] = 0.5 * (x / length) + 0.5;
      out[offset + 1] = 0.5 * (y / length) + 0.5;
      out[offset + 2] = 0.5 * (z / length) + 0.5;
      return;
    }
    case 'colour':
      for (let c = 0; c < 3; c++) out[offset + c] = toDisplay(values[3 * index + c]);
      return;
    case 'categorical': {
      const categories = mapping.categories;
      const k = Math.min(categories.length - 1, Math.max(0, Math.round(values[index])));
      for (let c = 0; c < 3; c++) out[offset + c] = categories[k].colour[c];
    }
  }
}

/** One RGB colour per element of `values`. */
export function mapColours(mapping: ColourMapping, values: ArrayLike<number>): Float32Array {
  const count = values.length / valueComponents(mapping);
  const colours = new Float32Array(3 * count);
  for (let i = 0; i < count; i++) mapColour(mapping, values, i, colours, 3 * i);
  return colours;
}

/** The mapping's range in words, for captions. */
export function describeMapping(mapping: ColourMapping): string {
  switch (mapping.kind) {
    case 'linear':
      return `${mapping.low.toPrecision(3)} to ${mapping.high.toPrecision(3)}`;
    case 'log':
      return `log scale, 1e${(mapping.top - mapping.decades).toFixed(1)} to 1e${mapping.top.toFixed(1)}`;
    case 'direction':
      return 'x, y, z as red, green, blue';
    case 'colour':
      return 'true colour';
    case 'categorical':
      return mapping.categories.map((c) => c.label).join(', ');
  }
}
