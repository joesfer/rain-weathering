/**
 * Stratified direction sets for gathering rays from a surfel.
 *
 * Every set starts from the same 2D Hammersley points, shifted by a random
 * offset per surfel (a Cranley-Patterson rotation, wrapping in [0, 1)²).
 * The shift keeps the points stratified, so each set covers its domain far
 * more evenly than independent random directions, while different surfels
 * get different directions and their errors don't line up into patterns.
 */

/** The `i`th of `count` 2D Hammersley points, as [u, v] in [0, 1)². */
export function hammersley(i: number, count: number, out: Float64Array): void {
  out[0] = (i + 0.5) / count;
  out[1] = radicalInverseBase2(i);
}

function radicalInverseBase2(i: number): number {
  let bits = i >>> 0;
  bits = ((bits << 16) | (bits >>> 16)) >>> 0;
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
  return bits / 4294967296;
}

/** Adds `shift` to a point of the unit square, wrapping each coordinate. */
export function rotateInSquare(point: Float64Array, shiftU: number, shiftV: number): void {
  point[0] = (point[0] + shiftU) % 1;
  point[1] = (point[1] + shiftV) % 1;
}

/**
 * An orthonormal frame around a unit vector `axis`: writes two unit vectors
 * perpendicular to it and to each other (Duff et al. 2017, branch-free and
 * stable for every axis).
 */
export function frameAround(axis: ArrayLike<number>, tangent: Float64Array, bitangent: Float64Array): void {
  const [x, y, z] = [axis[0], axis[1], axis[2]];
  const sign = z >= 0 ? 1 : -1;
  const a = -1 / (sign + z);
  const b = x * y * a;
  tangent[0] = 1 + sign * x * x * a;
  tangent[1] = sign * b;
  tangent[2] = -sign * x;
  bitangent[0] = b;
  bitangent[1] = sign + y * y * a;
  bitangent[2] = -y;
}

/**
 * Maps a point of the unit square to a direction on the hemisphere around
 * the local z axis, with density proportional to the cosine of its angle
 * from z. Uses the concentric square-to-disc map, which keeps neighbouring
 * points neighbours, then lifts the disc onto the hemisphere.
 */
export function cosineHemisphere(u: number, v: number, out: Float64Array): void {
  const a = 2 * u - 1;
  const b = 2 * v - 1;
  let r = 0;
  let phi = 0;
  if (a !== 0 || b !== 0) {
    if (Math.abs(a) > Math.abs(b)) {
      r = a;
      phi = (Math.PI / 4) * (b / a);
    } else {
      r = b;
      phi = Math.PI / 2 - (Math.PI / 4) * (a / b);
    }
  }
  out[0] = r * Math.cos(phi);
  out[1] = r * Math.sin(phi);
  out[2] = Math.sqrt(Math.max(0, 1 - out[0] * out[0] - out[1] * out[1]));
}

/**
 * Maps a point of the unit square to a direction in the cone of half-angle
 * `acos(cosHalfAngle)` around the local z axis, uniformly by solid angle.
 */
export function uniformCone(u: number, v: number, cosHalfAngle: number, out: Float64Array): void {
  const cosTheta = 1 - u * (1 - cosHalfAngle);
  const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
  const phi = 2 * Math.PI * v;
  out[0] = sinTheta * Math.cos(phi);
  out[1] = sinTheta * Math.sin(phi);
  out[2] = cosTheta;
}

/** Writes `local` expressed in the frame (tangent, bitangent, axis) into `out` at `offset`. */
export function toWorld(
  local: Float64Array,
  tangent: Float64Array,
  bitangent: Float64Array,
  axis: ArrayLike<number>,
  out: Float32Array,
  offset: number,
): void {
  for (let k = 0; k < 3; k++) {
    out[offset + k] = local[0] * tangent[k] + local[1] * bitangent[k] + local[2] * axis[k];
  }
}
