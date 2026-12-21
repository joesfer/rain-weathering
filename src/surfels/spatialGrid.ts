/**
 * Uniform grids over 3D points, for finding every point within a radius.
 *
 * A query radius up to the cell size is covered by the query point's cell
 * and its 26 neighbours.
 */

/** Cells per axis either side of the origin that a key can address. */
const CELL_RANGE = 1 << 16;
const AXIS_SPAN = 2 * CELL_RANGE;

/** Packs integer cell coordinates into one number, exact up to 2^51. */
export function cellKey(ix: number, iy: number, iz: number): number {
  if (Math.abs(ix) >= CELL_RANGE || Math.abs(iy) >= CELL_RANGE || Math.abs(iz) >= CELL_RANGE) {
    throw new RangeError(`Cell (${ix}, ${iy}, ${iz}) is outside the grid's range; use a larger cell size.`);
  }
  return ((ix + CELL_RANGE) * AXIS_SPAN + (iy + CELL_RANGE)) * AXIS_SPAN + (iz + CELL_RANGE);
}

/**
 * A grid that points can be added to one at a time, for building a point set
 * while querying it.
 */
export class GrowingGrid {
  private readonly cells = new Map<number, number[]>();

  constructor(
    private readonly cellSize: number,
    private readonly positions: ArrayLike<number>,
  ) {}

  insert(point: number): void {
    const key = this.keyAt(this.positions[3 * point], this.positions[3 * point + 1], this.positions[3 * point + 2]);
    const cell = this.cells.get(key);
    if (cell) cell.push(point);
    else this.cells.set(key, [point]);
  }

  /** Calls `visit` with every inserted point in the 27 cells around (x, y, z). */
  forEachNear(x: number, y: number, z: number, visit: (point: number) => void): void {
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const cell = this.cells.get(cellKey(cx + dx, cy + dy, cz + dz));
          if (cell) for (const point of cell) visit(point);
        }
      }
    }
  }

  /**
   * Whether any inserted point in the 27 cells around (x, y, z) satisfies
   * `test`, stopping at the first that does.
   */
  someNear(x: number, y: number, z: number, test: (point: number) => boolean): boolean {
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const cell = this.cells.get(cellKey(cx + dx, cy + dy, cz + dz));
          if (cell) for (const point of cell) if (test(point)) return true;
        }
      }
    }
    return false;
  }

  private keyAt(x: number, y: number, z: number): number {
    return cellKey(Math.floor(x / this.cellSize), Math.floor(y / this.cellSize), Math.floor(z / this.cellSize));
  }
}

/** Builds a grid over a fixed point set in one go. */
export function buildGrid(cellSize: number, positions: ArrayLike<number>, count: number): GrowingGrid {
  const grid = new GrowingGrid(cellSize, positions);
  for (let i = 0; i < count; i++) grid.insert(i);
  return grid;
}
