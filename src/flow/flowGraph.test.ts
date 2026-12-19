import { describe, expect, it } from 'vitest';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import { NO_LANDING } from './dripLanding.ts';
import { buildFlowGraph, partitionExponent, prepareFlowSurface, SurfelFate } from './flowGraph.ts';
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
  it('runs water down a gently tilted floor in every routing mode', () => {
    // A floor tilted 5 degrees, downhill towards +x.
    const spacing = 0.05;
    const tilt = (5 * Math.PI) / 180;
    const mesh = floor(1, 10);
    const positions = new Float32Array(mesh.positions);
    for (let v = 0; v < positions.length; v += 3) positions[v + 1] -= Math.tan(tilt) * positions[v];
    const normals = new Float32Array(mesh.normals.length);
    for (let v = 0; v < normals.length; v += 3) normals.set([Math.sin(tilt), Math.cos(tilt), 0], v);
    const surfels = sampleSurfels({ positions, normals, indices: mesh.indices }, { spacing, seed: 4 });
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

    for (const routing of ['adaptive', 'multiple', 'single'] as const) {
      const graph = buildFlowGraph(surface, { routing, dripThresholdDegrees: 45 });
      for (let i = 0; i < surfels.count; i++) {
        // Only the downhill rim has nowhere lower to go.
        if (x(i) < 0.5 - spacing) expect(graph.fate[i]).toBe(SurfelFate.flow);
        if (routing === 'single' && graph.fate[i] === SurfelFate.flow) expect(graph.offsets[i + 1] - graph.offsets[i]).toBe(1);
        for (let k = graph.offsets[i]; k < graph.offsets[i + 1]; k++) {
          expect(surfels.positions[3 * graph.targets[k] + 1]).toBeLessThan(surfels.positions[3 * i + 1]);
        }
      }
      // All the rain ends on the downhill rim.
      const routed = routeRain(graph, surfels.areas);
      routed.pooled.forEach((water, i) => {
        if (water > 0) expect(x(i)).toBeGreaterThan(0.5 - spacing);
      });
    }
  });

  it('spreads water on gentle slopes and gathers it on steep ones', () => {
    expect(partitionExponent(0)).toBeCloseTo(1.1, 12);
    expect(partitionExponent(0.5)).toBeCloseTo(5.55, 12);
    expect(partitionExponent(1)).toBeCloseTo(10, 12);
    expect(partitionExponent(50)).toBeCloseTo(10, 12);

    // The same neighbourhood, gentle and steep: the steepest neighbour's share
    // grows with the slope.
    const shareOfSteepest = (slope: number) => {
      const spacing = 0.05;
      const mesh = floor(1, 10);
      const positions = new Float32Array(mesh.positions);
      for (let v = 0; v < positions.length; v += 3) positions[v + 1] -= slope * positions[v];
      const surfels = sampleSurfels({ positions, normals: mesh.normals, indices: mesh.indices }, { spacing, seed: 4 });
      const neighbours = buildNeighbourGraph(surfels, NEIGHBOUR_RADIUS_IN_SPACINGS * spacing);
      const surface = prepareFlowSurface({
        count: surfels.count, positions: surfels.positions, normals: surfels.normals,
        neighbourOffsets: neighbours.offsets, neighbourIndices: neighbours.indices,
        dripLanding: new Int32Array(surfels.count).fill(NO_LANDING),
      });
      const graph = buildFlowGraph(surface, { routing: 'adaptive', dripThresholdDegrees: 45 });
      let total = 0;
      let n = 0;
      for (let i = 0; i < surfels.count; i++) {
        if (graph.fate[i] !== SurfelFate.flow || Math.abs(surfels.positions[3 * i]) > 0.3) continue;
        let best = 0;
        for (let k = graph.offsets[i]; k < graph.offsets[i + 1]; k++) best = Math.max(best, graph.fractions[k]);
        total += best;
        n++;
      }
      return total / n;
    };
    const gentle = shareOfSteepest(Math.tan((3 * Math.PI) / 180));
    const steep = shareOfSteepest(Math.tan((60 * Math.PI) / 180));
    expect(gentle).toBeLessThan(0.6);
    expect(steep).toBeGreaterThan(0.8);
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
