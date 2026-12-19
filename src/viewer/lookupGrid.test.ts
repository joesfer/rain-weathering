import { describe, expect, it } from 'vitest';
import { createRandom } from '../random.ts';
import { buildLookupGrid, forEachCandidate, reorderValues } from './lookupGrid.ts';

function randomPoints(count: number, seed: number, extent: readonly number[]): Float32Array {
  const random = createRandom(seed);
  const points = new Float32Array(3 * count);
  for (let i = 0; i < 3 * count; i++) points[i] = extent[i % 3] * random();
  return points;
}

describe('buildLookupGrid', () => {
  it('finds exactly the points a brute-force search finds within the cell size', () => {
    const count = 3000;
    // A flat box, so one axis has a single cell.
    const positions = randomPoints(count, 1, [1, 0.05, 0.7]);
    const radius = 0.083;
    const grid = buildLookupGrid(positions, new Float32Array(3 * count), radius);
    expect(grid.dims).toEqual([13, 1, 9]);

    // Queries inside the bounds and up to two radii outside them.
    const queries = randomPoints(500, 2, [1.4, 0.4, 1.1]).map((v, i) => v - [0.2, 0.2, 0.2][i % 3]);
    for (let q = 0; q < 500; q++) {
      const [x, y, z] = [queries[3 * q], queries[3 * q + 1], queries[3 * q + 2]];
      const near = (px: number, py: number, pz: number) => (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2 < radius * radius;
      const expected: number[] = [];
      for (let i = 0; i < count; i++) if (near(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])) expected.push(i);
      const found: number[] = [];
      forEachCandidate(grid, x, y, z, (k) => {
        if (near(grid.positions[3 * k], grid.positions[3 * k + 1], grid.positions[3 * k + 2])) found.push(grid.order[k]);
      });
      expect(found.sort((a, b) => a - b)).toEqual(expected);
    }
  });

  it('sorts surfels by cell and reorders their values to match', () => {
    const count = 1000;
    const positions = randomPoints(count, 3, [1, 1, 1]);
    const grid = buildLookupGrid(positions, positions, 0.25);
    expect(grid.cellStart[grid.cellStart.length - 1]).toBe(count);
    expect([...grid.order].sort((a, b) => a - b)).toEqual([...Array(count).keys()]);
    const ids = Float32Array.from({ length: count }, (_, i) => i);
    expect(reorderValues(grid, ids, 1)).toEqual(Float32Array.from(grid.order));
    expect(grid.normals).toEqual(grid.positions);
    for (let c = 0; c + 1 < grid.cellStart.length; c++) {
      const [nx, ny] = grid.dims;
      const cell = [c % nx, Math.floor(c / nx) % ny, Math.floor(c / (nx * ny))];
      for (let k = grid.cellStart[c]; k < grid.cellStart[c + 1]; k++) {
        for (let a = 0; a < 3; a++) {
          expect(Math.min(grid.dims[a] - 1, Math.floor((grid.positions[3 * k + a] - grid.origin[a]) / 0.25))).toBe(cell[a]);
        }
      }
    }
  });

  it('refuses a grid whose cell offsets exceed the budget', () => {
    const positions = randomPoints(10, 4, [1, 1, 1]);
    expect(() => buildLookupGrid(positions, positions, 0.01, 1024 * 1024)).toThrow(/cell offsets/);
  });
});
