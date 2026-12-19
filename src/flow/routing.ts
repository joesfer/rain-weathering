import { SurfelFate, type FlowGraph } from './flowGraph.ts';

export interface RoutedWater {
  /** Water passing through each surfel: its own rain plus everything flowing or dripping in. */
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
