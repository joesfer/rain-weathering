import { SurfelFate, type FlowGraph } from '../flow/flowGraph.ts';

export interface Carried {
  /** Amount of the substance left on each surfel. */
  readonly left: Float64Array;
  /** Amount that drips off the mesh. */
  readonly leaving: number;
}

/**
 * Carries a dissolved substance along with the water, in one sweep over the
 * flow graph from the highest surfel down.
 *
 * Each surfel adds `source` to the water passing over it. Where some of that
 * water, `drying`, stays behind and dries, it leaves its share of the
 * substance; the rest moves on. A pool keeps its water, so it keeps all of
 * the substance too. Nothing settles out of running water, because
 * rain runoff holds far less copper than it could dissolve.
 *
 * `rain` and `drying` are volumes in the same unit, over the same time.
 * The substance is conserved: the total source equals the total left plus
 * `leaving`.
 */
export function carryDown(graph: FlowGraph, rain: ArrayLike<number>, source: ArrayLike<number>, drying: ArrayLike<number>): Carried {
  const { fate, offsets, targets, fractions, order } = graph;
  const count = order.length;
  const water = new Float64Array(count);
  const carried = new Float64Array(count);
  const left = new Float64Array(count);
  let leaving = 0;
  for (let r = 0; r < count; r++) {
    const i = order[r];
    water[i] += rain[i];
    carried[i] += source[i];
    const a = offsets[i], b = offsets[i + 1];
    const kept = fate[i] !== SurfelFate.pool && water[i] > drying[i] ? drying[i] / water[i] : 1;
    left[i] = kept * carried[i];
    const onward = carried[i] - left[i];
    if (a === b) leaving += onward;
    for (let k = a; k < b; k++) {
      water[targets[k]] += water[i] * fractions[k];
      carried[targets[k]] += onward * fractions[k];
    }
  }
  return { left, leaving };
}
