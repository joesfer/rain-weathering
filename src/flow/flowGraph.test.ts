import { describe, expect, it } from 'vitest';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import { NO_LANDING } from './dripLanding.ts';
import { buildFlowGraph, prepareFlowSurface, SurfelFate } from './flowGraph.ts';
import { routeRain } from './routing.ts';

/** A horizontal square of side `size` centred on the origin at height `y`. */
function floor(size: number, y: number): TriangleMesh {
  const h = size / 2;
  return {
    positions: new Float32Array([-h, y, -h, -h, y, h, h, y, h, h, y, -h]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
}

describe('buildFlowGraph', () => {
  it('moves water across surfels whose heights tie but whose normals tilt', () => {
    // Every surfel lies at exactly one height, as float32 rounding makes
    // happen on near-flat faces, but the normals say the surface tilts 5
    // degrees, downhill towards +x.
    const spacing = 0.05;
    const surfels = sampleSurfels(floor(1, 10), { spacing, seed: 4 });
    const tilt = (5 * Math.PI) / 180;
    for (let i = 0; i < surfels.count; i++) surfels.normals.set([Math.sin(tilt), Math.cos(tilt), 0], 3 * i);
    const neighbours = buildNeighbourGraph(surfels, NEIGHBOUR_RADIUS_IN_SPACINGS * spacing);
    const surface = prepareFlowSurface({
      count: surfels.count,
      positions: surfels.positions,
      normals: surfels.normals,
      neighbourOffsets: neighbours.offsets,
      neighbourIndices: neighbours.indices,
      dripLanding: new Int32Array(surfels.count).fill(NO_LANDING),
    });
    const x = (i: number) => surfels.positions[3 * i];

    for (const routing of ['multiple', 'single'] as const) {
      const graph = buildFlowGraph(surface, { routing, dripThresholdDegrees: 45 });
      for (let i = 0; i < surfels.count; i++) {
        // Only the downhill rim has nowhere to go.
        if (x(i) < 0.5 - spacing) expect(graph.fate[i]).toBe(SurfelFate.flow);
        if (routing === 'single' && graph.fate[i] === SurfelFate.flow) expect(graph.offsets[i + 1] - graph.offsets[i]).toBe(1);
        for (let k = graph.offsets[i]; k < graph.offsets[i + 1]; k++) expect(x(graph.targets[k])).toBeGreaterThan(x(i));
      }
      // All the rain ends on the downhill rim.
      const routed = routeRain(graph, surfels.areas);
      routed.pooled.forEach((water, i) => {
        if (water > 0) expect(x(i)).toBeGreaterThan(0.5 - spacing);
      });
    }
  });

  it('drips water off a flat ceiling even when the threshold lets overhangs hold it', () => {
    // A ceiling has no downhill direction and nowhere lower to go, and nothing
    // holds water against it: every surfel is a low point facing down.
    const spacing = 0.1;
    const surfels = sampleSurfels(floor(1, 1), { spacing, seed: 2 });
    for (let i = 0; i < surfels.count; i++) surfels.normals.set([0, -1, 0], 3 * i);
    const neighbours = buildNeighbourGraph(surfels, NEIGHBOUR_RADIUS_IN_SPACINGS * spacing);
    const surface = prepareFlowSurface({
      count: surfels.count,
      positions: surfels.positions,
      normals: surfels.normals,
      neighbourOffsets: neighbours.offsets,
      neighbourIndices: neighbours.indices,
      dripLanding: new Int32Array(surfels.count).fill(NO_LANDING),
    });
    const graph = buildFlowGraph(surface, { routing: 'multiple', dripThresholdDegrees: 90 });
    expect(graph.fate.every((fate) => fate === SurfelFate.dripOffMesh)).toBe(true);
    expect(buildFlowGraph(surface, { routing: 'multiple', dripThresholdDegrees: 89 }).fate.every((fate) => fate === SurfelFate.dripOffMesh)).toBe(true);
  });
});
