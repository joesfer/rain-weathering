/**
 * Maps scalars to colours with the viridis ramp: perceptually even, and
 * readable by people with colour-blindness.
 */
const VIRIDIS_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [0.267, 0.005, 0.329],
  [0.231, 0.322, 0.545],
  [0.129, 0.569, 0.549],
  [0.369, 0.788, 0.384],
  [0.993, 0.906, 0.144],
];

/** Writes the colour for `t` in [0, 1] into `out` at `offset`, clamping `t`. */
export function viridis(t: number, out: Float32Array, offset: number): void {
  const x = Math.min(1, Math.max(0, t)) * (VIRIDIS_STOPS.length - 1);
  const i = Math.min(VIRIDIS_STOPS.length - 2, Math.floor(x));
  const f = x - i;
  const a = VIRIDIS_STOPS[i];
  const b = VIRIDIS_STOPS[i + 1];
  for (let k = 0; k < 3; k++) out[offset + k] = a[k] + f * (b[k] - a[k]);
}

/** Colours every value, scaled so the smallest maps to 0 and the largest to 1. */
export function colourScalars(values: ArrayLike<number>): Float32Array {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    min = Math.min(min, values[i]);
    max = Math.max(max, values[i]);
  }
  const range = max > min ? max - min : 1;
  const colours = new Float32Array(3 * values.length);
  for (let i = 0; i < values.length; i++) viridis((values[i] - min) / range, colours, 3 * i);
  return colours;
}

/** Colours unit vectors by mapping each component from [-1, 1] to [0, 1]. */
export function colourDirections(vectors: Float32Array): Float32Array {
  const colours = new Float32Array(vectors.length);
  for (let i = 0; i < vectors.length; i++) colours[i] = 0.5 * vectors[i] + 0.5;
  return colours;
}

/**
 * Colours non-negative values on a log scale, for quantities spanning orders
 * of magnitude: the largest maps to 1, and anything `decades` powers of ten
 * below it, or zero, maps to 0.
 */
export function colourLogScalars(values: ArrayLike<number>, decades = 6): Float32Array {
  let max = 0;
  for (let i = 0; i < values.length; i++) max = Math.max(max, values[i]);
  const top = Math.log10(max > 0 ? max : 1);
  const colours = new Float32Array(3 * values.length);
  for (let i = 0; i < values.length; i++) {
    const t = values[i] > 0 ? 1 + (Math.log10(values[i]) - top) / decades : 0;
    viridis(t, colours, 3 * i);
  }
  return colours;
}
