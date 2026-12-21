import { beforeAll, describe, expect, it } from 'vitest';
import { cantileverDimensions, createCantilever } from '../mesh/cantilever.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS, type NeighbourGraph } from './neighbourGraph.ts';
import { sampleSurfels } from './sampling.ts';
import type { Surfels } from './surfels.ts';

const spacing = 0.05;
let surfels: Surfels;
let graph: NeighbourGraph;

beforeAll(() => {
  surfels = sampleSurfels(createCantilever(), { spacing, seed: 1 });
  graph = buildNeighbourGraph(surfels, NEIGHBOUR_RADIUS_IN_SPACINGS * spacing);
});

const slabTop = cantileverDimensions.slab.center[1] + cantileverDimensions.slab.size[1] / 2;
const slabBottom = cantileverDimensions.slab.center[1] - cantileverDimensions.slab.size[1] / 2;

function isOn(s: Surfels, i: number, height: number, normalY: number): boolean {
  return Math.abs(s.positions[3 * i + 1] - height) < 1e-5 && Math.abs(s.normals[3 * i + 1] - normalY) < 1e-5;
}

describe('buildNeighbourGraph', () => {
  it('is symmetric', () => {
    const { offsets, indices } = graph;
    for (let i = 0; i < surfels.count; i++) {
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        const j = indices[k];
        const back = indices.subarray(offsets[j], offsets[j + 1]);
        expect(back.includes(i)).toBe(true);
      }
    }
  });

  it('never links the slab top to its underside', () => {
    const { offsets, indices } = graph;
    for (let i = 0; i < surfels.count; i++) {
      if (!isOn(surfels, i, slabTop, 1)) continue;
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        expect(isOn(surfels, indices[k], slabBottom, -1)).toBe(false);
      }
    }
  });

  it('gives flat interior surfels about one ring of neighbours', () => {
    const { offsets } = graph;
    let total = 0;
    let n = 0;
    for (let i = 0; i < surfels.count; i++) {
      const x = surfels.positions[3 * i], z = surfels.positions[3 * i + 2];
      if (isOn(surfels, i, slabTop, 1) && Math.abs(x) < 0.5 && Math.abs(z) < 0.5) {
        total += offsets[i + 1] - offsets[i];
        n++;
      }
    }
    // A maximal Poisson-disk set packs about 0.6 surfels per spacing^2, so a
    // radius of two spacings holds about one ring: six or seven neighbours.
    const mean = total / n;
    expect(mean).toBeGreaterThan(5);
    expect(mean).toBeLessThan(9);
  });
});
