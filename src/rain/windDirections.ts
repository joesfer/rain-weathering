/**
 * The wind directions rain is precomputed for, and how a rain event with any
 * wind direction is made from them. Pure functions, shared by the
 * precompute and the page.
 *
 * Wind azimuths are evenly spaced: direction k blows towards azimuth
 * k · 360° / count, measured in the horizontal xz plane from +x towards +z.
 * Rain falls along the downward vertical tilted by `tilt` towards the
 * azimuth the wind blows to.
 */

export type Vec3 = [number, number, number];

/** Azimuth of wind direction `k` of `count`, in degrees. */
export function windAzimuthDegrees(k: number, count: number): number {
  return (360 * k) / count;
}

/** The unit direction rain falls along, for a wind towards `azimuthDegrees`. */
export function rainDirection(azimuthDegrees: number, tiltDegrees: number): Vec3 {
  const azimuth = (azimuthDegrees * Math.PI) / 180;
  const tilt = (tiltDegrees * Math.PI) / 180;
  return [Math.sin(tilt) * Math.cos(azimuth), -Math.cos(tilt), Math.sin(tilt) * Math.sin(azimuth)];
}

/**
 * The two precomputed wind directions either side of an azimuth, and their
 * weights. Weights fall linearly with angular distance, sum to 1, and wrap
 * past 360°, so a precomputed azimuth gets weight 1 on itself.
 */
export interface WindBlend {
  readonly lower: number;
  readonly upper: number;
  readonly lowerWeight: number;
  readonly upperWeight: number;
}

export function blendWindDirections(azimuthDegrees: number, count: number): WindBlend {
  const position = ((((azimuthDegrees / 360) * count) % count) + count) % count;
  const lower = Math.floor(position) % count;
  const upperWeight = position - Math.floor(position);
  return { lower, upper: (lower + 1) % count, lowerWeight: 1 - upperWeight, upperWeight };
}

/**
 * Rain flux per unit area on every surfel for a wind towards
 * `azimuthDegrees`, blended from flux precomputed per wind direction.
 * `flux` holds `count` values per surfel, surfel after surfel.
 */
export function blendRainFlux(
  flux: Float32Array,
  count: number,
  azimuthDegrees: number,
  out = new Float32Array(flux.length / count),
): Float32Array {
  const { lower, upper, lowerWeight, upperWeight } = blendWindDirections(azimuthDegrees, count);
  for (let i = 0; i < out.length; i++) {
    out[i] = lowerWeight * flux[count * i + lower] + upperWeight * flux[count * i + upper];
  }
  return out;
}
