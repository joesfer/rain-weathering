import { beforeAll, describe, expect, it } from 'vitest';
import { cantileverDimensions, createCantilever } from '../mesh/cantilever.ts';
import { surfaceArea, type TriangleMesh } from '../mesh/triangleMesh.ts';
import { createRandom } from '../random.ts';
import { samplePointsOnSurface, sampleSurfels } from './sampling.ts';
import { buildGrid } from './spatialGrid.ts';
import { distanceSquared, normalsAgree, type Surfels } from './surfels.ts';

const spacing = 0.05;
let mesh: TriangleMesh;
let surfels: Surfels;

beforeAll(() => {
  mesh = createCantilever();
  surfels = sampleSurfels(mesh, { spacing, seed: 1 });
});

const slabTop = cantileverDimensions.slab.center[1] + cantileverDimensions.slab.size[1] / 2;
const slabBottom = cantileverDimensions.slab.center[1] - cantileverDimensions.slab.size[1] / 2;

function isOn(s: Surfels, i: number, height: number, normalY: number): boolean {
  return Math.abs(s.positions[3 * i + 1] - height) < 1e-5 && Math.abs(s.normals[3 * i + 1] - normalY) < 1e-5;
}

describe('sampleSurfels', () => {
  it('gives identical surfels for the same seed', () => {
    const again = sampleSurfels(mesh, { spacing, seed: 1 });
    expect(again.count).toBe(surfels.count);
    expect(again.positions).toEqual(surfels.positions);
  });

  it('keeps surfels on the same side at least one spacing apart', () => {
    const grid = buildGrid(spacing, surfels.positions, surfels.count);
    let closest = Infinity;
    for (let i = 0; i < surfels.count; i++) {
      const p = surfels.positions;
      grid.forEachNear(p[3 * i], p[3 * i + 1], p[3 * i + 2], (j) => {
        if (j !== i && normalsAgree(surfels.normals, i, surfels.normals, j)) {
          closest = Math.min(closest, distanceSquared(p, i, p, j));
        }
      });
    }
    // Positions are stored as 32-bit floats, so allow a hair under the spacing.
    expect(Math.sqrt(closest)).toBeGreaterThan(spacing * (1 - 1e-5));
  });

  it('covers the surface without gaps', () => {
    const probes = samplePointsOnSurface(mesh, 20000, createRandom(2));
    const grid = buildGrid(2 * spacing, surfels.positions, surfels.count);
    let worst = 0;
    for (let q = 0; q < 20000; q++) {
      let nearest = Infinity;
      const p = probes.positions;
      grid.forEachNear(p[3 * q], p[3 * q + 1], p[3 * q + 2], (s) => {
        if (normalsAgree(probes.normals, q, surfels.normals, s)) {
          nearest = Math.min(nearest, distanceSquared(p, q, surfels.positions, s));
        }
      });
      worst = Math.max(worst, Math.sqrt(nearest));
    }
    expect(worst).toBeLessThan(1.5 * spacing);
  });

  it('shares the surface area out between surfels', () => {
    const total = surfels.areas.reduce((sum, a) => sum + a, 0);
    expect(total).toBeCloseTo(surfaceArea(mesh), 4);
    expect(Math.min(...surfels.areas)).toBeGreaterThan(0);
  });

  it('samples both sides of the thin slab', () => {
    let top = 0;
    let bottom = 0;
    for (let i = 0; i < surfels.count; i++) {
      if (isOn(surfels, i, slabTop, 1)) top++;
      if (isOn(surfels, i, slabBottom, -1)) bottom++;
    }
    // Both faces are 1.5 x 1.5; a maximal Poisson-disk set packs about 0.6 / spacing^2.
    expect(top).toBeGreaterThan(400);
    expect(Math.abs(top - bottom) / top).toBeLessThan(0.15);
  });
});
