import { buildGrid } from './spatialGrid.ts';
import { normalsAgree } from './surfels.ts';

/** Lists of surfels, one after another: list `i` is `indices[offsets[i]]` up to `indices[offsets[i + 1]]`. */
export interface SurfelLists {
  readonly offsets: Uint32Array;
  readonly indices: Uint32Array;
}

/** For every surfel, itself and the surfels on its own side within `radius`. */
export function surfelsWithin(positions: Float32Array, normals: Float32Array, count: number, radius: number): SurfelLists {
  const grid = buildGrid(radius, positions, count);
  const offsets = new Uint32Array(count + 1);
  const reach2 = radius * radius;
  let indices = new Uint32Array(16 * count);
  let used = 0;
  for (let i = 0; i < count; i++) {
    const x = positions[3 * i], y = positions[3 * i + 1], z = positions[3 * i + 2];
    grid.forEachNear(x, y, z, (j) => {
      const dx = positions[3 * j] - x, dy = positions[3 * j + 1] - y, dz = positions[3 * j + 2] - z;
      if (dx * dx + dy * dy + dz * dz > reach2 || !normalsAgree(normals, i, normals, j)) return;
      if (used === indices.length) {
        const larger = new Uint32Array(2 * used);
        larger.set(indices);
        indices = larger;
      }
      indices[used++] = j;
    });
    offsets[i + 1] = used;
  }
  return { offsets, indices: indices.slice(0, used) };
}
