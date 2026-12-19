import { describe, expect, it } from 'vitest';
import { createCantilever } from '../mesh/cantilever.ts';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import { evaluateField, wendland } from './fieldKernel.ts';
import { buildLookupGrid, reorderValues } from './lookupGrid.ts';
import { transferToVertices } from './vertexTransfer.ts';

/** A unit square tilted to y = 0.3x + 0.2z, split into `n` × `n` quads. */
function tiltedPlane(n: number): TriangleMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const length = Math.hypot(0.3, 1, 0.2);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = i / n, z = j / n;
      positions.push(x, 0.3 * x + 0.2 * z, z);
      normals.push(-0.3 / length, 1 / length, -0.2 / length);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) };
}

const spacing = 0.02;
const radius = 2 * spacing;
const plane = tiltedPlane(60);
const planeSurfels = sampleSurfels(plane, { spacing, seed: 1 });
const planeGrid = buildLookupGrid(planeSurfels.positions, planeSurfels.normals, radius);

describe('wendland', () => {
  it('is one at the centre, zero from the radius out, and falls in between', () => {
    expect(wendland(0, 1)).toBe(1);
    expect(wendland(1, 1)).toBe(0);
    expect(wendland(1.5, 1)).toBe(0);
    expect(wendland(0.3, 1)).toBeGreaterThan(wendland(0.6, 1));
  });
});

describe('transferToVertices', () => {
  it('reproduces a constant field exactly', () => {
    const values = new Float32Array(planeSurfels.count).fill(0.37);
    const field = transferToVertices({ grid: planeGrid, values, components: 1, nearest: false }, plane.positions, plane.normals);
    for (let v = 0; v < field.weights.length; v++) {
      expect(field.weights[v]).toBeGreaterThan(0);
      expect(field.values[v]).toBeCloseTo(0.37, 6);
    }
  });

  it('reproduces a linear field away from the edges to within a fraction of a spacing', () => {
    // A normalised kernel sum reproduces constants exactly but linear fields
    // only up to the offset between the query point and the weighted centre
    // of its surfels. Measure the error as that offset: the height error over
    // the height gradient along the plane, in spacings.
    const gradient = Math.hypot(0.3, 0.2) / Math.hypot(0.3, 1, 0.2);
    const heights = new Float32Array(planeSurfels.count);
    for (let i = 0; i < planeSurfels.count; i++) heights[i] = planeSurfels.positions[3 * i + 1];
    const values = reorderValues(planeGrid, heights, 1);
    const field = transferToVertices({ grid: planeGrid, values, components: 1, nearest: false }, plane.positions, plane.normals);
    let worst = 0;
    let sum = 0;
    let interior = 0;
    for (let v = 0; v < field.weights.length; v++) {
      const x = plane.positions[3 * v], z = plane.positions[3 * v + 2];
      if (Math.min(x, z, 1 - x, 1 - z) < radius) continue;
      const offset = Math.abs(field.values[v] - plane.positions[3 * v + 1]) / gradient / spacing;
      worst = Math.max(worst, offset);
      sum += offset;
      interior++;
    }
    expect(sum / interior).toBeLessThan(0.15);
    expect(worst).toBeLessThan(0.6);
  });

  it('takes the nearest surfel on the same side for categorical values', () => {
    const ids = Float32Array.from({ length: planeSurfels.count }, (_, i) => i);
    const values = reorderValues(planeGrid, ids, 1);
    const out = new Float32Array(1);
    const [x, y, z] = [0.5, 0.3 * 0.5 + 0.2 * 0.5, 0.5];
    expect(evaluateField({ grid: planeGrid, values, components: 1, nearest: true }, x, y, z, 0, 1, 0, out, 0)).toBe(1);
    let best = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < planeSurfels.count; i++) {
      const p = planeSurfels.positions;
      const d = (p[3 * i] - x) ** 2 + (p[3 * i + 1] - y) ** 2 + (p[3 * i + 2] - z) ** 2;
      if (d < bestDistance) [best, bestDistance] = [i, d];
    }
    expect(out[0]).toBe(best);
  });
});

describe('the same-side rule', () => {
  it('keeps the slab underside out of the field on its top', () => {
    const mesh = createCantilever();
    const surfels = sampleSurfels(mesh, { spacing: 0.05, seed: 1 });
    // A radius wider than the slab, so underside surfels are within reach.
    const wide = 0.15;
    const grid = buildLookupGrid(surfels.positions, surfels.normals, wide);
    const side = new Float32Array(surfels.count);
    for (let i = 0; i < surfels.count; i++) side[i] = surfels.normals[3 * i + 1] > 0.5 ? 1 : -1;
    const query = { grid, values: reorderValues(grid, side, 1), components: 1, nearest: false };

    const out = new Float32Array(1);
    let undersideInReach = 0;
    for (let x = -0.6; x <= 0.6; x += 0.1) {
      for (let z = -0.6; z <= 0.6; z += 0.1) {
        expect(evaluateField(query, x, 1.6, z, 0, 1, 0, out, 0)).toBeGreaterThan(0);
        expect(out[0]).toBeCloseTo(1, 5);
        for (let i = 0; i < surfels.count; i++) {
          const p = surfels.positions;
          const d = Math.hypot(p[3 * i] - x, p[3 * i + 1] - 1.6, p[3 * i + 2] - z);
          if (d < wide && surfels.normals[3 * i + 1] < -0.5) undersideInReach++;
        }
      }
    }
    expect(undersideInReach).toBeGreaterThan(100);
  });
});
