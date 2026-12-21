import { describe, expect, it } from 'vitest';
import { cantileverDimensions, createCantilever } from '../mesh/cantilever.ts';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import { findDripLandings, NO_LANDING } from './dripLanding.ts';

/** A horizontal square of side `size` centred on the origin at height `y`. */
function floor(size: number, y: number): TriangleMesh {
  const h = size / 2;
  return {
    positions: new Float32Array([-h, y, -h, -h, y, h, h, y, h, h, y, -h]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
}

describe('findDripLandings', () => {
  it('never lands on a surfel facing the wrong way, nor on one beyond two spacings', () => {
    const spacing = 0.1;
    const mesh = floor(4, 0);
    const surfels = {
      count: 5,
      positions: new Float32Array([
        0, 1, 0, // a source on the underside of something above the floor
        0.01, 0, 0, // right below it, but facing down
        0.6, 0, 0, // six spacings away, facing up
        2, 1, 0, // a second source
        2.15, 0, 0, // 1.5 spacings from where its drop hits, facing up
      ]),
      normals: new Float32Array([0, -1, 0, 0, -1, 0, 0, 1, 0, 0, -1, 0, 0, 1, 0]),
    };
    const landing = findDripLandings(mesh, surfels, spacing);
    // Nothing within reach faces the drop: as on the inside of a closed
    // solid, it leaves the mesh.
    expect(landing[0]).toBe(NO_LANDING);
    expect(landing[3]).toBe(4);
    // The surfels on the floor: their drops escape.
    expect(landing[1]).toBe(NO_LANDING);
    expect(landing[2]).toBe(NO_LANDING);
  });

  it('lands drops from the cantilever\'s slab on the plinth top, and lets the rest escape', () => {
    const spacing = 0.1;
    const mesh = createCantilever();
    const surfels = sampleSurfels(mesh, { spacing, seed: 1 });
    const landing = findDripLandings(mesh, surfels, spacing);
    const { plinth, slab } = cantileverDimensions;
    const plinthTop = plinth.center[1] + plinth.size[1] / 2;
    const slabBottom = slab.center[1] - slab.size[1] / 2;
    let slabDrips = 0;
    for (let i = 0; i < surfels.count; i++) {
      const y = surfels.positions[3 * i + 1];
      const ny = surfels.normals[3 * i + 1];
      // Surfels facing straight up never drip.
      if (ny > 0.9999) expect(landing[i]).toBe(NO_LANDING);
      if (ny < -0.9999 && Math.abs(y - slabBottom) < 1e-5) {
        slabDrips++;
        const j = landing[i];
        expect(surfels.positions[3 * j + 1]).toBeCloseTo(plinthTop, 5);
        expect(surfels.normals[3 * j + 1]).toBeCloseTo(1, 5);
      }
      // Nothing lies below the plinth's underside.
      if (ny < -0.9999 && Math.abs(y) < 1e-5) expect(landing[i]).toBe(NO_LANDING);
    }
    expect(slabDrips).toBeGreaterThan(100);
  });
});
