import { BufferAttribute, BufferGeometry, DoubleSide, Ray } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';

export interface RayHit {
  /** Index of the hit triangle in the mesh's own triangle order. */
  readonly triangle: number;
  readonly distance: number;
  readonly point: readonly [number, number, number];
}

/**
 * Ray queries against a mesh through a bounding volume hierarchy
 * (three-mesh-bvh), on the CPU. Triangles count from both sides, so a ray
 * leaving a surface through the back of a thin part is still blocked.
 *
 * This is the only module that casts rays. An Embree-based precompute would
 * replace it and nothing else.
 */
export class RayCaster {
  private readonly bvh: MeshBVH;
  private readonly ray = new Ray();

  constructor(mesh: TriangleMesh) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
    geometry.setIndex(new BufferAttribute(mesh.indices, 1));
    // Indirect mode sorts its own list of triangles and leaves the index
    // buffer alone, so a hit's triangle index is the mesh's own.
    this.bvh = new MeshBVH(geometry, { indirect: true });
  }

  /** The nearest hit along a unit direction, or null if the ray escapes. */
  firstHit(origin: ArrayLike<number>, direction: ArrayLike<number>, maxDistance = Infinity): RayHit | null {
    this.set(origin, direction);
    const hit = this.bvh.raycastFirst(this.ray, DoubleSide, 0, maxDistance);
    if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) return null;
    return { triangle: hit.faceIndex, distance: hit.distance, point: [hit.point.x, hit.point.y, hit.point.z] };
  }

  /** Whether anything blocks a unit direction within `maxDistance`. */
  occluded(origin: ArrayLike<number>, direction: ArrayLike<number>, maxDistance = Infinity): boolean {
    return this.firstHit(origin, direction, maxDistance) !== null;
  }

  private set(origin: ArrayLike<number>, direction: ArrayLike<number>): void {
    this.ray.origin.set(origin[0], origin[1], origin[2]);
    this.ray.direction.set(direction[0], direction[1], direction[2]);
  }
}

/**
 * How far off the surface a ray from a surfel starts, as a fraction of the
 * surfel spacing. Starting on the surface would let the ray hit the
 * surfel's own triangle.
 */
export const RAY_ORIGIN_OFFSET_IN_SPACINGS = 0.01;

/** Writes into `out` the point `offset` off surfel `i` along its normal. */
export function offsetFromSurface(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  i: number,
  offset: number,
  out: Float32Array | number[],
): void {
  for (let k = 0; k < 3; k++) out[k] = positions[3 * i + k] + offset * normals[3 * i + k];
}
