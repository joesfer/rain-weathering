/**
 * Corrosion of the metal: four layers per surfel, each a thickness in
 * micrometres, from the metal outwards.
 *
 * - Oxide (cuprite, brown-black). It grows by diffusion through the layers
 *   already there, so it slows down as they thicken; alone it grows with the
 *   square root of time.
 * - Green patina (brochantite). It forms from dissolved copper where rain
 *   washes the surface, so it grows steadily and does not slow down.
 * - Green left by water that carried copper from further up (see
 *   `carry.ts`). The same mineral, kept apart because it is looser and paler.
 * - Soot and dust. It settles everywhere, mostly on surfaces that face the
 *   open sky, and washing removes a share of it each year.
 *
 * Diffusion-limited oxide and precipitation-limited green follow FitzGerald
 * et al. (2006). The oxide and green rates are set so that a century gives
 * the thicknesses measured on old copper roofs (Chang et al. 2017): 1 to
 * 10 µm of oxide and 9 to 17 µm of green. They are net rates, after what the
 * rain takes away. The soot rates are guesses, set by eye against the Osaka
 * photo.
 */

export interface Layers {
  readonly oxide: Float32Array;
  readonly green: Float32Array;
  readonly carriedGreen: Float32Array;
  readonly soot: Float32Array;
}

export interface CorrosionRates {
  /** Oxide growth, in µm² per year: thickness gained times the thickness already in the way. */
  oxide: number;
  /** How much 1 µm of green slows the oxide, compared with 1 µm of oxide: green is porous. */
  greenBarrier: number;
  /** Green gained per year at a washing of 1, in µm. */
  green: number;
  /** Soot settling per year on level ground under an open sky, in µm. Dirtier air means more. */
  soot: number;
  /** Share of the soot removed per year at a washing of 1. */
  sootRemoval: number;
}

export const defaultCorrosionRates: CorrosionRates = {
  oxide: 0.5,
  greenBarrier: 0.3,
  green: 0.08,
  soot: 0.12,
  sootRemoval: 0.8,
};

/** Oxide thinner than this, in µm, no longer speeds up growth, so bare metal does not grow oxide infinitely fast. */
const THINNEST_BARRIER = 0.3;

export function bareMetal(count: number): Layers {
  return {
    oxide: new Float32Array(count),
    green: new Float32Array(count),
    carriedGreen: new Float32Array(count),
    soot: new Float32Array(count),
  };
}

/**
 * How strongly water washes a surfel: about 1 where rain lands on a
 * half-exposed surface or a full rivulet runs, and 0.03 where neither
 * reaches, for dew and stray drops.
 *
 * `landed` is rain landing per unit area, as a share of the rain on open
 * level ground. `runoff` is the water running past, as metres of open level
 * ground whose rain it carries. Landed rain counts in proportion; running
 * water counts fully once there is enough to keep the metal wet.
 */
export function washing(landed: number, runoff: number): number {
  return 0.03 + landed / 0.5 + (1 - Math.exp(-runoff / 0.06));
}

/**
 * The share of the soot rate that settles on a surfel, from its sky
 * visibility and how far its normal points up. A share of 0.3 reaches every
 * surface, however sheltered.
 */
export function sootSettling(skyVisibility: number, normalY: number): number {
  return 0.3 + 0.7 * skyVisibility * (0.5 + 0.5 * Math.max(0, normalY));
}

export interface YearConditions {
  /** Washing of each surfel, from `washing`. */
  readonly washing: ArrayLike<number>;
  /** Share of the soot rate settling on each surfel, from `sootSettling`. */
  readonly settling: ArrayLike<number>;
  /** How fast each surfel's metal corrodes compared with the average. */
  readonly unevenness: ArrayLike<number>;
  /** Green left by water on each surfel, in µm per year. */
  readonly carriedGreen: ArrayLike<number>;
}

/** Grows `layers` by one year. */
export function corrodeOneYear(layers: Layers, conditions: YearConditions, rates: CorrosionRates): void {
  const { oxide, green, carriedGreen, soot } = layers;
  const { washing: w, settling, unevenness: m } = conditions;
  for (let i = 0; i < oxide.length; i++) {
    oxide[i] += (rates.oxide * m[i]) / (Math.max(oxide[i], THINNEST_BARRIER) + rates.greenBarrier * green[i]);
    green[i] += rates.green * m[i] * w[i];
    carriedGreen[i] += conditions.carriedGreen[i];
    soot[i] += rates.soot * settling[i] - Math.min(1, rates.sootRemoval * w[i]) * soot[i];
  }
}
