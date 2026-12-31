import { buildFlowGraph, prepareFlowSurface, type FlowGraph } from '../../src/flow/flowGraph.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../../src/surfels/neighbourGraph.ts';
import type { FigureScene } from './scene.ts';

/** The simulation's flow graph over a scene's surfels. */
export function flowGraphOf({ positions, normals, areas, spacing, dripLanding }: Pick<FigureScene, 'positions' | 'normals' | 'areas' | 'spacing' | 'dripLanding'>): FlowGraph {
  const count = areas.length;
  const neighbourRadius = NEIGHBOUR_RADIUS_IN_SPACINGS * spacing;
  const neighbours = buildNeighbourGraph({ count, positions, normals, areas }, neighbourRadius);
  return buildFlowGraph(prepareFlowSurface({
    count, positions, normals, neighbourRadius, dripLanding, neighbourOffsets: neighbours.offsets, neighbourIndices: neighbours.indices,
  }));
}
