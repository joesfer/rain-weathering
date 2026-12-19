/**
 * Surfels: points sampled evenly over a mesh surface. Each stands for the
 * patch of surface nearest to it, and stores that patch's area.
 *
 * Positions and normals hold three floats per surfel.
 */
export interface Surfels {
  readonly count: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly areas: Float32Array;
}

/**
 * Two points are on the same side of the surface when their normals are
 * within 60 degrees of each other. This stops a point on top of a thin part
 * being treated as near a point on its underside.
 */
export const SAME_SIDE_MIN_DOT = Math.cos(Math.PI / 3);

export function normalsAgree(a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): boolean {
  return a[3 * i] * b[3 * j] + a[3 * i + 1] * b[3 * j + 1] + a[3 * i + 2] * b[3 * j + 2] >= SAME_SIDE_MIN_DOT;
}

export function distanceSquared(a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): number {
  const dx = a[3 * i] - b[3 * j];
  const dy = a[3 * i + 1] - b[3 * j + 1];
  const dz = a[3 * i + 2] - b[3 * j + 2];
  return dx * dx + dy * dy + dz * dz;
}
