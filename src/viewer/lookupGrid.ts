/**
 * A dense uniform grid over the surfels for the field reconstruction, laid
 * out for upload to the GPU: surfels sorted by cell, so each cell's surfels
 * are contiguous, and one offset per cell into that order.
 *
 * Cells are `cellSize` wide, the kernel radius, so every surfel within the
 * radius of a point lies in the point's cell or one of its 26 neighbours.
 * The grid spans the surfels' bounding box; a point outside it still finds
 * every surfel within the radius, because cells outside hold none.
 */

/** The most bytes the cell offsets may take before the page refuses to build the grid. */
export const MAX_CELL_START_BYTES = 100 * 1024 * 1024;

export interface LookupGrid {
  readonly cellSize: number;
  /** The corner of cell (0, 0, 0). */
  readonly origin: readonly [number, number, number];
  /** Cells along x, y and z. Cell (ix, iy, iz) is number ix + nx * (iy + ny * iz). */
  readonly dims: readonly [number, number, number];
  /** Cell c's surfels are sorted entries cellStart[c] to cellStart[c + 1]. */
  readonly cellStart: Uint32Array;
  /** Sorted entry k is surfel order[k]. */
  readonly order: Uint32Array;
  /** Positions and normals in sorted order, three floats per surfel. */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
}

/** Bytes the cell offsets of a grid with this cell size over these positions would take. */
export function cellStartBytes(positions: Float32Array, cellSize: number): number {
  const { dims } = gridBounds(positions, cellSize);
  return 4 * (dims[0] * dims[1] * dims[2] + 1);
}

/**
 * Builds the grid by counting sort: count the surfels in each cell, turn the
 * counts into offsets, then place each surfel at its cell's next slot.
 * Throws if the cell offsets would exceed `maxCellStartBytes`.
 */
export function buildLookupGrid(
  positions: Float32Array,
  normals: Float32Array,
  cellSize: number,
  maxCellStartBytes = MAX_CELL_START_BYTES,
): LookupGrid {
  const count = positions.length / 3;
  const { origin, dims } = gridBounds(positions, cellSize);
  const cellCount = dims[0] * dims[1] * dims[2];
  const bytes = 4 * (cellCount + 1);
  if (bytes > maxCellStartBytes) {
    throw new Error(
      `The lookup grid needs ${dims.join(' × ')} cells, ${(bytes / 2 ** 20).toFixed(0)} MB of cell offsets, `
      + `over the ${(maxCellStartBytes / 2 ** 20).toFixed(0)} MB budget; use a larger kernel radius or a coarser cache.`,
    );
  }

  const cellOf = new Uint32Array(count);
  const cellStart = new Uint32Array(cellCount + 1);
  for (let i = 0; i < count; i++) {
    const c = cellIndex(origin, dims, cellSize, positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]);
    cellOf[i] = c;
    cellStart[c + 1]++;
  }
  for (let c = 0; c < cellCount; c++) cellStart[c + 1] += cellStart[c];

  const next = cellStart.slice(0, cellCount);
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[next[cellOf[i]]++] = i;

  return {
    cellSize,
    origin,
    dims,
    cellStart,
    order,
    positions: reorder(order, positions, 3),
    normals: reorder(order, normals, 3),
  };
}

/** Copies per-surfel values, `components` per surfel, into the grid's sorted order. */
export function reorderValues(grid: LookupGrid, values: ArrayLike<number>, components: number): Float32Array {
  return reorder(grid.order, values, components);
}

/**
 * Calls `visit` with the sorted index of every surfel in the 27 cells around
 * (x, y, z): a superset of those within `cellSize` of it.
 */
export function forEachCandidate(grid: LookupGrid, x: number, y: number, z: number, visit: (k: number) => void): void {
  const { origin, dims, cellSize, cellStart } = grid;
  const [nx, ny, nz] = dims;
  const cx = Math.floor((x - origin[0]) / cellSize);
  const cy = Math.floor((y - origin[1]) / cellSize);
  const cz = Math.floor((z - origin[2]) / cellSize);
  // Cells adjacent along x are adjacent in memory, so each row of three is one range.
  const x0 = Math.max(cx - 1, 0);
  const x1 = Math.min(cx + 1, nx - 1);
  if (x0 > x1) return;
  for (let iz = Math.max(cz - 1, 0); iz <= Math.min(cz + 1, nz - 1); iz++) {
    for (let iy = Math.max(cy - 1, 0); iy <= Math.min(cy + 1, ny - 1); iy++) {
      const row = nx * (iy + ny * iz);
      const end = cellStart[row + x1 + 1];
      for (let k = cellStart[row + x0]; k < end; k++) visit(k);
    }
  }
}

function gridBounds(positions: Float32Array, cellSize: number) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], positions[i + a]);
      max[a] = Math.max(max[a], positions[i + a]);
    }
  }
  if (positions.length === 0) min.fill(0), max.fill(0);
  const dims = [0, 1, 2].map((a) => Math.floor((max[a] - min[a]) / cellSize) + 1) as [number, number, number];
  return { origin: [min[0], min[1], min[2]] as [number, number, number], dims };
}

function cellIndex(origin: readonly number[], dims: readonly number[], cellSize: number, x: number, y: number, z: number): number {
  const ix = Math.min(dims[0] - 1, Math.floor((x - origin[0]) / cellSize));
  const iy = Math.min(dims[1] - 1, Math.floor((y - origin[1]) / cellSize));
  const iz = Math.min(dims[2] - 1, Math.floor((z - origin[2]) / cellSize));
  return ix + dims[0] * (iy + dims[1] * iz);
}

function reorder(order: Uint32Array, values: ArrayLike<number>, components: number): Float32Array {
  const sorted = new Float32Array(order.length * components);
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    for (let c = 0; c < components; c++) sorted[components * k + c] = values[components * i + c];
  }
  return sorted;
}
