import { describe, expect, it } from 'vitest';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import { findDripLandings, NO_LANDING } from './dripLanding.ts';
import { buildFlowGraph, partitionExponent, prepareFlowSurface, SurfelFate } from './flowGraph.ts';
import { routeRain, uniformRain } from './routing.ts';

/** A horizontal square of side `size` centred on the origin at height `y`. */
function floor(size: number, y: number): TriangleMesh {
  const h = size / 2;
  return {
    positions: new Float32Array([-h, y, -h, -h, y, h, h, y, h, h, y, -h]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
}

/**
 * A closed prism from a convex polygon in the xy plane, counter-clockwise,
 * extruded along z from -halfWidth to halfWidth, with flat normals.
 */
function prism(polygon: readonly (readonly [number, number])[], halfWidth: number): TriangleMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const triangle = (a: number[], b: number[], c: number[]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(nn[0], nn[1], nn[2]);
    for (const vertex of [a, b, c]) { positions.push(...vertex); normals.push(nn[0] / length, nn[1] / length, nn[2] / length); }
  };
  const k = polygon.length;
  for (let i = 0; i < k; i++) {
    const [ax, ay] = polygon[i], [bx, by] = polygon[(i + 1) % k];
    triangle([ax, ay, halfWidth], [ax, ay, -halfWidth], [bx, by, -halfWidth]);
    triangle([ax, ay, halfWidth], [bx, by, -halfWidth], [bx, by, halfWidth]);
  }
  for (let i = 1; i < k - 1; i++) {
    triangle([...polygon[0], halfWidth], [...polygon[i], halfWidth], [...polygon[i + 1], halfWidth]);
    triangle([...polygon[0], -halfWidth], [...polygon[i + 1], -halfWidth], [...polygon[i], -halfWidth]);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: Uint32Array.from(positions.slice(0, positions.length / 3), (_, i) => i) };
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

    for (const routing of ['downhill', 'adaptive', 'multiple', 'single'] as const) {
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

  it('fills a dip in a tilted floor to its rim and spills it downhill', () => {
    // A floor tilted 5 degrees towards +x, with a dip three spacings deep
    // upslope of its middle. Its downhill rim faces down, like the rounded
    // underside of an edge, so water drips off there.
    const spacing = 0.05;
    const tilt = (5 * Math.PI) / 180;
    const surfels = sampleSurfels(floor(1, 10), { spacing, seed: 6 });
    const dipCentre = [-0.2, 0], dipRadius = 0.15, dipDepth = 3 * spacing;
    for (let i = 0; i < surfels.count; i++) {
      const x = surfels.positions[3 * i], z = surfels.positions[3 * i + 2];
      const r = Math.hypot(x - dipCentre[0], z - dipCentre[1]);
      const dip = r < dipRadius ? dipDepth * (1 - r / dipRadius) ** 2 : 0;
      surfels.positions[3 * i + 1] -= Math.tan(tilt) * x + dip;
      surfels.normals.set(x > 0.5 - spacing ? [0.5, -Math.sqrt(0.75), 0] : [Math.sin(tilt), Math.cos(tilt), 0], 3 * i);
    }
    const neighbours = buildNeighbourGraph(surfels, NEIGHBOUR_RADIUS_IN_SPACINGS * spacing);
    const surface = prepareFlowSurface({
      count: surfels.count,
      positions: surfels.positions,
      normals: surfels.normals,
      neighbourOffsets: neighbours.offsets,
      neighbourIndices: neighbours.indices,
      dripLanding: new Int32Array(surfels.count).fill(NO_LANDING),
      neighbourRadius: NEIGHBOUR_RADIUS_IN_SPACINGS * spacing,
    });
    const x = (i: number) => surfels.positions[3 * i];
    const y = (i: number) => surfels.positions[3 * i + 1];
    const centre = Array.from({ length: surfels.count }, (_, i) => i)
      .reduce((best, i) => (Math.hypot(x(i) - dipCentre[0], surfels.positions[3 * i + 2] - dipCentre[1])
        < Math.hypot(x(best) - dipCentre[0], surfels.positions[3 * best + 2] - dipCentre[1]) ? i : best));

    for (const routing of ['downhill', 'adaptive', 'multiple', 'single'] as const) {
      const graph = buildFlowGraph(surface, { routing, dripThresholdDegrees: 45 });
      // The dip fills to one level: water stands more than a spacing deep at
      // its bottom, and less deep than the dip, because the tilted rim spills
      // on its downhill side.
      const depth = graph.fill[centre] - y(centre);
      expect(depth).toBeGreaterThan(spacing);
      expect(depth).toBeLessThan(dipDepth);
      for (let i = 0; i < surfels.count; i++) {
        if (graph.fill[i] > y(i)) expect(graph.fill[i]).toBe(graph.fill[centre]);
      }
      // Nothing pools; every drop drips off the downhill rim.
      const routed = routeRain(graph, surfels.areas);
      expect(routed.pooled.every((water) => water === 0)).toBe(true);
      expect(Math.abs(routed.leaving - routed.rainTotal) / routed.rainTotal).toBeLessThan(1e-12);
      // Water from the bottom of the dip leaves over its downhill rim.
      const fromCentre = new Float64Array(surfels.count);
      fromCentre[centre] = 1;
      const path = routeRain(graph, fromCentre).accumulated;
      for (let i = 0; i < surfels.count; i++) {
        if (path[i] > 0.5 && x(i) < dipCentre[0] - spacing) expect(graph.fill[i]).toBeGreaterThan(y(i));
      }
      expect(Array.from(path).some((w, i) => w > 0.5 && x(i) > dipCentre[0] + dipRadius)).toBe(true);
      // The full dip is one pond, and every surfel in it shows all the water
      // passing through: the rain on the pond and on the slope above it.
      const pondSurfels = Array.from({ length: surfels.count }, (_, i) => i).filter((i) => graph.pond[i] >= 0);
      expect(new Set(pondSurfels.map((i) => graph.pond[i])).size).toBe(1);
      expect(pondSurfels).toContain(centre);
      for (const i of pondSurfels) {
        expect(routed.accumulated[i]).toBeCloseTo(routed.accumulated[centre], 12);
        expect(routed.accumulated[i]).toBeGreaterThan(surfels.areas[i]);
      }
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

  it('drips from the foot of a face that meets the base too sharply to wrap round', () => {
    // A 45° wedge in cross-section, with its edge at (1, 0): a row of
    // surfels down its sloping face, and a row along its base, facing down. The edge is sharper
    // than 60°, so the base surfels count as the far face of a thin part and
    // water can't wrap round to them; nothing lies below, so nothing lands.
    const step = 0.1;
    const positions: number[] = [];
    const normals: number[] = [];
    for (let k = 0; k < 10; k++) { positions.push(k * step, 0.95 - k * step, 0); normals.push(Math.SQRT1_2, Math.SQRT1_2, 0); }
    for (let k = 0; k < 10; k++) { positions.push(k * step, 0, 0); normals.push(0, -1, 0); }
    const count = positions.length / 3;
    const surfels = { count, positions: new Float32Array(positions), normals: new Float32Array(normals), areas: new Float32Array(count).fill(1) };
    const radius = 2.5 * step;
    const neighbours = buildNeighbourGraph(surfels, radius);
    const surface = prepareFlowSurface({
      count, positions: surfels.positions, normals: surfels.normals,
      neighbourOffsets: neighbours.offsets, neighbourIndices: neighbours.indices,
      dripLanding: new Int32Array(count).fill(NO_LANDING), neighbourRadius: radius,
    });
    const graph = buildFlowGraph(surface, { routing: 'adaptive', dripThresholdDegrees: 45 });
    // The lowest surfel on the face, half a step above the edge, is a dead
    // end: it drips off.
    expect(graph.fate[9]).toBe(SurfelFate.dripOffMesh);
    const rain = new Float64Array(count);
    for (let k = 0; k < 10; k++) rain[k] = 1;
    const routed = routeRain(graph, rain);
    expect(routed.leaving).toBeCloseTo(10, 9);
    expect(routed.pooled.every((water) => water === 0)).toBe(true);
  });

  it('drips water off a knife edge where it reaches it, not along the edge to its ends', () => {
    // A wedge 2 long and 1 wide in mid air: its top slopes down 20° to a 40°
    // knife edge along x = 1, its underside slopes back up, and end caps
    // close it at z = ±0.5. The edge is sharper than 60°, so the underside
    // is the far face of a thin part and water can't wrap round to it.
    // Water on the top reaches the lip all along it and should fall there.
    const spacing = 0.05;
    const h = 2 * Math.tan((20 * Math.PI) / 180);
    const mesh = prism([[-1, 1 - h], [1, 1], [-1, 1 + h]], 0.5);
    const surfels = sampleSurfels(mesh, { spacing, seed: 1 });
    const neighbours = buildNeighbourGraph(surfels, NEIGHBOUR_RADIUS_IN_SPACINGS * spacing);
    const surface = prepareFlowSurface({
      count: surfels.count, positions: surfels.positions, normals: surfels.normals,
      neighbourOffsets: neighbours.offsets, neighbourIndices: neighbours.indices,
      dripLanding: findDripLandings(mesh, surfels, spacing), neighbourRadius: NEIGHBOUR_RADIUS_IN_SPACINGS * spacing,
    });
    const graph = buildFlowGraph(surface);
    const routed = routeRain(graph, uniformRain(surfels.normals, surfels.areas));
    expect(routed.pooled.every((water) => water === 0)).toBe(true);
    // Water leaving the mesh, per 0.1-wide strip along the edge.
    const strips = new Float64Array(10);
    for (let i = 0; i < surfels.count; i++) {
      if (graph.fate[i] !== SurfelFate.dripOffMesh) continue;
      const z = surfels.positions[3 * i + 2];
      strips[Math.min(9, Math.max(0, Math.floor((z + 0.5) * 10)))] += routed.accumulated[i];
    }
    const mean = routed.leaving / strips.length;
    // Running along the edge would send it all to the end strips.
    expect((strips[0] + strips[9]) / routed.leaving).toBeLessThan(0.4);
    for (const water of strips) expect(water / mean).toBeGreaterThan(0.3);
  });
});
