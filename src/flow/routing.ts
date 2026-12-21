import { SurfelFate, type FlowGraph } from './flowGraph.ts';

export interface RoutedWater {
  /**
   * Water passing through each surfel: its own rain plus everything flowing
   * or dripping in. A full pond is one body of water, so each of its surfels
   * shows the water passing through the whole pond.
   */
  readonly accumulated: Float64Array;
  /** Water each pool keeps; zero for surfels that pass their water on. */
  readonly pooled: Float64Array;
  /** Water dripping off the mesh. */
  readonly leaving: number;
  readonly rainTotal: number;
}

/**
 * Routes one rain event over the flow graph. Every edge leads later in the
 * sweep order, so a single sweep from the highest surfel down passes each
 * surfel's total water on once it is complete.
 *
 * Water is conserved: the rain total equals the pooled total plus `leaving`.
 */
export function routeRain(graph: FlowGraph, rain: ArrayLike<number>): RoutedWater {
  const { fate, offsets, targets, fractions, order } = graph;
  const count = fate.length;
  const accumulated = new Float64Array(count);
  const pooled = new Float64Array(count);
  let leaving = 0;
  let rainTotal = 0;

  for (let r = 0; r < count; r++) {
    const i = order[r];
    rainTotal += rain[i];
    const water = (accumulated[i] += rain[i]);
    switch (fate[i]) {
      case SurfelFate.pool:
        pooled[i] = water;
        break;
      case SurfelFate.dripOffMesh:
        leaving += water;
        break;
      default:
        for (let k = offsets[i]; k < offsets[i + 1]; k++) accumulated[targets[k]] += water * fractions[k];
    }
  }

  // A pond's throughflow is what leaves it: the water of its surfels whose
  // edges lead out of the pond.
  const { pond } = graph;
  let ponds = 0;
  for (let i = 0; i < count; i++) ponds = Math.max(ponds, pond[i] + 1);
  if (ponds > 0) {
    const throughflow = new Float64Array(ponds);
    for (let i = 0; i < count; i++) {
      if (pond[i] < 0) continue;
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        if (pond[targets[k]] !== pond[i]) throughflow[pond[i]] += accumulated[i] * fractions[k];
      }
      if (fate[i] === SurfelFate.pool) throughflow[pond[i]] += accumulated[i];
    }
    for (let i = 0; i < count; i++) if (pond[i] >= 0) accumulated[i] = throughflow[pond[i]];
  }
  return { accumulated, pooled, leaving, rainTotal };
}

/**
 * Rain falling straight down at `intensity` per unit of horizontal area:
 * each upward-facing surfel catches intensity * n_y * area. Nothing shelters
 * one surfel from another.
 */
export function uniformRain(normals: Float32Array, areas: Float32Array, intensity = 1): Float64Array {
  const rain = new Float64Array(areas.length);
  for (let i = 0; i < areas.length; i++) rain[i] = intensity * Math.max(0, normals[3 * i + 1]) * areas[i];
  return rain;
}
