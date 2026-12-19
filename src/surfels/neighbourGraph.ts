import { buildGrid } from './spatialGrid.ts';
import { distanceSquared, normalsAgree, type Surfels } from './surfels.ts';

/**
 * Which surfels neighbour which, in compressed sparse row form: surfel i's
 * neighbours are `indices[offsets[i]]` up to `indices[offsets[i + 1]]`, in
 * increasing order.
 */
export interface NeighbourGraph {
  readonly offsets: Uint32Array;
  readonly indices: Uint32Array;
}

/** Neighbours lie within this many spacings of each other. */
export const NEIGHBOUR_RADIUS_IN_SPACINGS = 2;

/**
 * Links each surfel to every surfel within `radius` on the same side of the
 * surface. Both conditions are symmetric, so the graph is undirected.
 */
export function buildNeighbourGraph(surfels: Surfels, radius: number): NeighbourGraph {
  const { count, positions, normals } = surfels;
  const grid = buildGrid(radius, positions, count);
  const radiusSquared = radius * radius;
  const offsets = new Uint32Array(count + 1);
  const indices: number[] = [];
  const found: number[] = [];

  for (let i = 0; i < count; i++) {
    found.length = 0;
    grid.forEachNear(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2], (j) => {
      if (j !== i
        && distanceSquared(positions, i, positions, j) < radiusSquared
        && normalsAgree(normals, i, normals, j)) {
        found.push(j);
      }
    });
    found.sort((a, b) => a - b);
    for (const j of found) indices.push(j);
    offsets[i + 1] = indices.length;
  }
  return { offsets, indices: new Uint32Array(indices) };
}
