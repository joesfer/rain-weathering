import { describe, expect, it } from 'vitest';
import { SurfelFate, type FlowGraph } from '../flow/flowGraph.ts';
import { carryDown } from './carry.ts';

/** Four surfels in a chain, each passing all its water to the next; the last drips off the mesh. */
const chain: FlowGraph = {
  fate: Uint8Array.of(SurfelFate.flow, SurfelFate.flow, SurfelFate.flow, SurfelFate.dripOffMesh),
  offsets: Uint32Array.of(0, 1, 2, 3, 3),
  targets: Uint32Array.of(1, 2, 3),
  fractions: Float64Array.of(1, 1, 1),
  order: Uint32Array.of(0, 1, 2, 3),
  pond: Int32Array.of(-1, -1, -1, -1),
  fill: new Float64Array(4),
};

describe('carrying a substance with the water', () => {
  it('loses none of it', () => {
    const { left, leaving } = carryDown(chain, [1, 0.5, 0, 0.2], [3, 1, 0, 2], [0.1, 0.3, 0.05, 0.4]);
    expect(left.reduce((a, b) => a + b, 0) + leaving).toBeCloseTo(6, 12);
  });

  it('leaves the share of the water that dries', () => {
    const { left, leaving } = carryDown(chain, [2, 0, 0, 0], [8, 0, 0, 0], [0, 0.5, 0, 1]);
    expect(Array.from(left)).toEqual([0, 2, 0, 3]);
    expect(leaving).toBe(3);
  });

  it('leaves all of it where all the water dries', () => {
    const { left, leaving } = carryDown(chain, [1, 0, 0, 0], [4, 0, 0, 0], [0, 0, 5, 0]);
    expect(left[2]).toBe(4);
    expect(leaving).toBe(0);
  });

  it('leaves all of it in a pool', () => {
    const pool = { ...chain, fate: Uint8Array.of(SurfelFate.flow, SurfelFate.flow, SurfelFate.flow, SurfelFate.pool) };
    expect(carryDown(pool, [1, 0, 0, 0], [4, 0, 0, 0], [0, 0, 0, 0.1]).left[3]).toBe(4);
  });
});
