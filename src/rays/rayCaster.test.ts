import { describe, expect, it } from 'vitest';
import { cantileverDimensions, createCantilever } from '../mesh/cantilever.ts';
import { RayCaster } from './rayCaster.ts';

const caster = new RayCaster(createCantilever());
const { plinth, slab } = cantileverDimensions;
const plinthTop = plinth.center[1] + plinth.size[1] / 2;
const slabTop = slab.center[1] + slab.size[1] / 2;
const slabBottom = slab.center[1] - slab.size[1] / 2;
const up = [0, 1, 0];
const down = [0, -1, 0];
const offset = 1e-4;

describe('RayCaster', () => {
  it('finds the plinth below the slab', () => {
    const hit = caster.firstHit([0.5, slabBottom - offset, 0.5], down);
    expect(hit).not.toBeNull();
    expect(hit!.point[1]).toBeCloseTo(plinthTop, 5);
    expect(hit!.distance).toBeCloseTo(slabBottom - offset - plinthTop, 5);
  });

  it('sees open sky above the slab', () => {
    expect(caster.occluded([0.5, slabTop + offset, 0.5], up)).toBe(false);
  });

  it('blocks the sky above the plinth under the slab, but not beyond it', () => {
    expect(caster.occluded([0.5, plinthTop + offset, 0.5], up)).toBe(true);
    expect(caster.occluded([0.9, plinthTop + offset, 0.9], up)).toBe(false);
  });

  it('counts triangles from behind', () => {
    // From just inside the slab, upwards: the slab's top faces away.
    expect(caster.occluded([0.5, slabTop - offset, 0.5], up)).toBe(true);
  });

  it('reports the hit triangle by its index in the mesh', () => {
    const mesh = createCantilever();
    const hit = caster.firstHit([0.9, slabTop + 1, 0.9], down)!;
    for (let k = 0; k < 3; k++) {
      expect(mesh.positions[3 * mesh.indices[3 * hit.triangle + k] + 1]).toBeCloseTo(plinthTop, 6);
    }
  });

  it('respects the maximum distance', () => {
    expect(caster.occluded([0.5, plinthTop + offset, 0.5], up, 0.5)).toBe(false);
  });
});
