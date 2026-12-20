import { beforeAll, describe, expect, it } from 'vitest';
import { cantileverDimensions, createCantilever } from '../mesh/cantilever.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import type { Surfels } from '../surfels/surfels.ts';
import { findDripLandings, NO_LANDING } from './dripLanding.ts';
import { buildFlowGraph, prepareFlowSurface, SurfelFate, type FlowGraph, type FlowOptions, type FlowSurface } from './flowGraph.ts';
import { routeRain, uniformRain } from './routing.ts';

const spacing = 0.05;
const { plinth, post, slab, incline } = cantileverDimensions;
const plinthTop = plinth.center[1] + plinth.size[1] / 2;
const slabBottom = slab.center[1] - slab.size[1] / 2;
const postHalf = post.size[0] / 2;
const angle = (incline.angleDegrees * Math.PI) / 180;
/** Down the incline's slope, which descends towards +x. */
const downslope = [Math.cos(angle), -Math.sin(angle), 0];
const inclineUp = [Math.sin(angle), Math.cos(angle), 0];

let surfels: Surfels;
let landing: Int32Array;
let surface: FlowSurface;
let graph: FlowGraph;

beforeAll(() => {
  const mesh = createCantilever();
  surfels = sampleSurfels(mesh, { spacing, seed: 1 });
  const neighbours = buildNeighbourGraph(surfels, NEIGHBOUR_RADIUS_IN_SPACINGS * spacing);
  landing = findDripLandings(mesh, surfels, spacing);
  surface = prepareFlowSurface({
    count: surfels.count,
    positions: surfels.positions,
    normals: surfels.normals,
    neighbourOffsets: neighbours.offsets,
    neighbourIndices: neighbours.indices,
    dripLanding: landing,
    neighbourRadius: NEIGHBOUR_RADIUS_IN_SPACINGS * spacing,
  });
  graph = buildFlowGraph(surface);
});

const x = (i: number) => surfels.positions[3 * i];
const y = (i: number) => surfels.positions[3 * i + 1];
const z = (i: number) => surfels.positions[3 * i + 2];
const normalDot = (i: number, v: readonly number[]) =>
  surfels.normals[3 * i] * v[0] + surfels.normals[3 * i + 1] * v[1] + surfels.normals[3 * i + 2] * v[2];

function surfelsWhere(test: (i: number) => boolean): number[] {
  const found: number[] = [];
  for (let i = 0; i < surfels.count; i++) if (test(i)) found.push(i);
  return found;
}

const isInclineTop = (i: number) => normalDot(i, inclineUp) > 0.9999;
const isInclineUnderside = (i: number) => normalDot(i, inclineUp) < -0.9999;
/** Distance down the incline's slope from its centre; the top's edges are at ±1. */
const alongSlope = (i: number) => (x(i) - incline.center[0]) * downslope[0] + (y(i) - incline.center[1]) * downslope[1];
const isSlabUnderside = (i: number) => Math.abs(y(i) - slabBottom) < 1e-5 && surfels.normals[3 * i + 1] < -0.9999;
const isPlinthTop = (i: number) => Math.abs(y(i) - plinthTop) < 1e-5 && surfels.normals[3 * i + 1] > 0.9999;
const isPostSide = (i: number) => Math.abs(surfels.normals[3 * i + 1]) < 1e-5
  && Math.abs(x(i)) <= postHalf + 1e-5 && Math.abs(z(i)) <= postHalf + 1e-5 && y(i) > plinthTop && y(i) < slabBottom;

/** Water arriving from one unit of rain on a single surfel. */
function routeFrom(g: FlowGraph, source: number) {
  const rain = new Float64Array(surfels.count);
  rain[source] = 1;
  return routeRain(g, rain);
}

/**
 * Every surfel passes its water on, every edge has a component along
 * `direction`, and on average water leaves each surfel close to it. Single
 * surfels near an edge of a face, with lopsided neighbours, deviate more.
 */
function expectToFlowAlong(g: FlowGraph, which: readonly number[], direction: readonly number[]): void {
  expect(which.length).toBeGreaterThan(50);
  let alignment = 0;
  for (const i of which) {
    expect(g.fate[i]).toBe(SurfelFate.flow);
    for (let k = g.offsets[i]; k < g.offsets[i + 1]; k++) {
      const j = g.targets[k];
      expect((x(j) - x(i)) * direction[0] + (y(j) - y(i)) * direction[1] + (z(j) - z(i)) * direction[2]).toBeGreaterThan(0);
    }
    const d = meanOutflowDirection(g, i);
    alignment += d[0] * direction[0] + d[1] * direction[1] + d[2] * direction[2];
  }
  expect(alignment / which.length).toBeGreaterThan(0.95);
}

/** The edge-weighted mean direction water leaves surfel i in, normalised. */
function meanOutflowDirection(g: FlowGraph, i: number): number[] {
  const d = [0, 0, 0];
  for (let k = g.offsets[i]; k < g.offsets[i + 1]; k++) {
    const j = g.targets[k];
    const length = Math.hypot(x(j) - x(i), y(j) - y(i), z(j) - z(i));
    d[0] += (g.fractions[k] * (x(j) - x(i))) / length;
    d[1] += (g.fractions[k] * (y(j) - y(i))) / length;
    d[2] += (g.fractions[k] * (z(j) - z(i))) / length;
  }
  const length = Math.hypot(d[0], d[1], d[2]);
  return d.map((v) => v / length);
}

describe('flow on the cantilever', () => {
  it('sends every edge later in the sweep order, so the graph has no cycles', () => {
    for (const routing of ['downhill', 'adaptive', 'multiple', 'single'] as const) {
      for (const dripThresholdDegrees of [0, 45, 90]) {
        const g = buildFlowGraph(surface, { routing, dripThresholdDegrees });
        const rank = new Uint32Array(surfels.count);
        g.order.forEach((i, r) => { rank[i] = r; });
        for (let i = 0; i < surfels.count; i++) {
          for (let k = g.offsets[i]; k < g.offsets[i + 1]; k++) {
            expect(rank[g.targets[k]]).toBeGreaterThan(rank[i]);
            // The water surface never rises.
            expect(g.fill[g.targets[k]]).toBeLessThanOrEqual(g.fill[i]);
          }
        }
      }
    }
  });

  it('runs water on the inclined plane straight down the slope', () => {
    const top = surfelsWhere(isInclineTop);
    // Away from the lower edge, every surfel passes its water down the slope.
    const awayFromEdge = top.filter((i) => alongSlope(i) < 1 - 2 * spacing);
    expectToFlowAlong(graph, awayFromEdge, downslope);

    // Water starting near the upper edge runs off the lower edge, wraps
    // round it and drips off the mesh, near the line straight down from where
    // it started. Spreading routing keeps every source within 3 spacings of
    // that line. A single-direction thread random-walks over the irregular
    // neighbours instead: over ten sampling seeds one went 10 spacings
    // astray, so for it the test checks the median drift, which still catches
    // a systematic bias (the worst median over those seeds was 5.2 spacings).
    const sources = top.filter((i) => alongSlope(i) < -0.9 && Math.abs(z(i)) < 0.3);
    expect(sources.length).toBeGreaterThan(10);
    for (const routing of ['downhill', 'adaptive', 'multiple', 'single'] as const) {
      const g = buildFlowGraph(surface, { routing, dripThresholdDegrees: 45 });
      const drifts: number[] = [];
      for (const source of sources) {
        const routed = routeFrom(g, source);
        expect(routed.leaving).toBeCloseTo(1, 12);
        let total = 0;
        let meanZ = 0;
        for (let i = 0; i < surfels.count; i++) {
          if (g.fate[i] !== SurfelFate.dripOffMesh || routed.accumulated[i] === 0) continue;
          total += routed.accumulated[i];
          meanZ += routed.accumulated[i] * z(i);
        }
        expect(total).toBeCloseTo(1, 12);
        drifts.push(Math.abs(meanZ / total - z(source)));
      }
      drifts.sort((a, b) => a - b);
      if (routing === 'single') expect(drifts[drifts.length >> 1]).toBeLessThan(6 * spacing);
      else expect(drifts[drifts.length - 1]).toBeLessThan(3 * spacing);
    }
  });

  it('wraps water round the incline\'s sharp lower edge instead of pooling there', () => {
    const routed = routeRain(graph, uniformRain(surfels.normals, surfels.areas));
    let inclineRain = 0;
    let inclinePooled = 0;
    for (let i = 0; i < surfels.count; i++) {
      if (x(i) < incline.center[0] - 1.5) continue;
      inclineRain += uniformRain(surfels.normals, surfels.areas)[i];
      inclinePooled += routed.pooled[i];
    }
    expect(inclineRain).toBeGreaterThan(0);
    expect(inclinePooled).toBe(0);
  });

  it('never passes water through the incline from its top to its underside', () => {
    const interior = surfelsWhere((i) => isInclineTop(i) && Math.abs(alongSlope(i)) < 1 - 2 * spacing && Math.abs(z(i)) < 0.5 - 2 * spacing);
    expect(interior.length).toBeGreaterThan(200);
    for (const i of interior) {
      for (let k = surface.flowOffsets[i]; k < surface.flowOffsets[i + 1]; k++) {
        expect(isInclineUnderside(surface.flowIndices[k])).toBe(false);
      }
    }
  });

  it('drips from the slab\'s underside onto the plinth, straight below', () => {
    const underside = surfelsWhere(isSlabUnderside);
    expect(underside.length).toBeGreaterThan(400);
    const distances: number[] = [];
    for (const i of underside) {
      expect(graph.fate[i]).toBe(SurfelFate.drip);
      const j = landing[i];
      expect(isPlinthTop(j)).toBe(true);
      distances.push(Math.hypot(x(j) - x(i), z(j) - z(i)) / spacing);
    }
    // Sampling guarantees a surfel within one spacing of every candidate
    // point, not of every point, so a few landings lie slightly further.
    distances.sort((a, b) => a - b);
    expect(distances[Math.floor(0.99 * distances.length)]).toBeLessThan(1);
    expect(distances[distances.length - 1]).toBeLessThan(1.1);
  });

  it('lands drips from beside the post on the plinth, not on the post', () => {
    const besidePost = surfelsWhere((i) => isSlabUnderside(i)
      && Math.max(Math.abs(x(i)), Math.abs(z(i))) > postHalf
      && Math.max(Math.abs(x(i)), Math.abs(z(i))) < postHalf + spacing);
    expect(besidePost.length).toBeGreaterThan(5);
    for (const i of besidePost) expect(isPlinthTop(landing[i])).toBe(true);
  });

  it('drips from the incline\'s underside off the mesh, unless the threshold lets it run', () => {
    const underside = surfelsWhere(isInclineUnderside);
    expect(underside.length).toBeGreaterThan(300);
    // The underside faces 60 degrees below the horizontal, and nothing lies below it.
    for (const i of underside) {
      expect(landing[i]).toBe(NO_LANDING);
      expect(graph.fate[i]).toBe(SurfelFate.dripOffMesh);
    }
    const clinging = buildFlowGraph(surface, { routing: 'multiple', dripThresholdDegrees: 70 });
    expectToFlowAlong(clinging, underside.filter((i) => alongSlope(i) < 1 - 2 * spacing), downslope);
  });

  it('runs water straight down the post\'s vertical sides, out across the plinth and off its edge', () => {
    const sides = surfelsWhere(isPostSide);
    expectToFlowAlong(graph, sides.filter((i) => y(i) > plinthTop + 2 * spacing), [0, -1, 0]);

    // Water from just under the slab runs down the post, crosses the crease
    // at its foot, crosses the level plinth top and drips off the mesh.
    const source = sides.reduce((best, i) => (y(i) > y(best) ? i : best));
    expect(y(source)).toBeGreaterThan(slabBottom - spacing);
    const routed = routeFrom(graph, source);
    expect(routed.pooled.every((water) => water === 0)).toBe(true);
    expect(routed.leaving).toBeCloseTo(1, 12);
    // Nearly all of it reaches the plinth's top from the post's foot.
    let ontoPlinth = 0;
    for (const i of sides) {
      for (let k = graph.offsets[i]; k < graph.offsets[i + 1]; k++) {
        if (isPlinthTop(graph.targets[k])) ontoPlinth += routed.accumulated[i] * graph.fractions[k];
      }
    }
    expect(ontoPlinth).toBeGreaterThan(0.95);
  });

  it('drains level faces to all their edges as a spreading film, never pooling', () => {
    const flat = surfelsWhere((i) => surfels.normals[3 * i + 1] > 0.9999);
    const reach = (i: number) => Math.max(Math.abs(x(i)), Math.abs(z(i)));
    const slabHalf = slab.size[0] / 2;
    const plinthHalf = plinth.size[0] / 2;
    const isSlabTop = (i: number) => y(i) > slabBottom;
    // Two spacings in from every edge the faces are level: nowhere is lower,
    // so water follows the film's potential, spreading to several neighbours
    // at the same height.
    const interior = flat.filter((i) => (Math.abs(y(i) - plinthTop) < 1e-5 && reach(i) < plinthHalf - 2 * spacing)
      || (isSlabTop(i) && reach(i) < slabHalf - 2 * spacing));
    expect(interior.length).toBeGreaterThan(1000);
    let edges = 0;
    for (const i of interior) {
      expect(graph.fate[i]).toBe(SurfelFate.flow);
      expect(graph.fill[i]).toBe(y(i));
      for (let k = graph.offsets[i]; k < graph.offsets[i + 1]; k++) expect(y(graph.targets[k])).toBe(y(i));
      edges += graph.offsets[i + 1] - graph.offsets[i];
    }
    expect(edges / interior.length).toBeGreaterThan(2);

    // Under uniform rain a film on a level square drains smoothly towards
    // every edge, curving into the corners: the diagonals, where the nearest
    // edge changes, are not divides. Along them a surfel carries nearly as
    // much water as one at the same distance from the edge elsewhere.
    const routed = routeRain(graph, uniformRain(surfels.normals, surfels.areas));
    const water = (i: number) => routed.accumulated[i] / surfels.areas[i];
    const band = (i: number) => slabHalf - reach(i) > 3 * spacing && slabHalf - reach(i) < 6 * spacing;
    const offDiagonal = (i: number) => Math.abs(Math.abs(x(i)) - Math.abs(z(i)));
    const mean = (list: number[]) => list.reduce((sum, i) => sum + water(i), 0) / list.length;
    const slabBand = interior.filter((i) => isSlabTop(i) && band(i));
    const onDiagonals = slabBand.filter((i) => offDiagonal(i) < 1.5 * spacing);
    const away = slabBand.filter((i) => offDiagonal(i) > 4 * spacing);
    expect(onDiagonals.length).toBeGreaterThan(10);
    expect(mean(onDiagonals) / mean(away)).toBeGreaterThan(0.6);

    // At the rim, the face beyond the edge is lower.
    const rim = flat.filter((i) => isSlabTop(i) && reach(i) > slabHalf - 0.2 * spacing);
    expect(rim.length).toBeGreaterThan(10);
    for (const i of rim) expect(graph.fate[i]).toBe(SurfelFate.flow);
  });

  it('conserves water: rain in equals water pooled plus water leaving the mesh', () => {
    const rains = [uniformRain(surfels.normals, surfels.areas), Float64Array.from(surfels.areas)];
    for (const routing of ['downhill', 'adaptive', 'multiple', 'single'] as const) {
      for (const dripThresholdDegrees of [0, 45, 90]) {
        const options: FlowOptions = { routing, dripThresholdDegrees };
        const g = buildFlowGraph(surface, options);
        for (const rain of rains) {
          const routed = routeRain(g, rain);
          const pooled = routed.pooled.reduce((sum, w) => sum + w, 0);
          expect(Math.abs(routed.rainTotal - pooled - routed.leaving) / routed.rainTotal).toBeLessThan(1e-12);
        }
      }
    }
    // Rain on every surfel, sheltered or not, drips off the undersides of
    // the plinth and the incline.
    expect(routeRain(graph, rains[1]).leaving).toBeGreaterThan(0);
  });

  it('accumulates more water further down the slope', () => {
    const routed = routeRain(graph, uniformRain(surfels.normals, surfels.areas));
    const top = surfelsWhere(isInclineTop);
    const mean = (from: number, to: number) => {
      const band = top.filter((i) => alongSlope(i) >= from && alongSlope(i) < to);
      return band.reduce((sum, i) => sum + routed.accumulated[i], 0) / band.length;
    };
    expect(mean(0.3, 0.6)).toBeGreaterThan(2 * mean(-0.9, -0.6));
  });

  it('drips the slab\'s underside onto the same landing at any threshold', () => {
    // The drip landing is precomputed for every downward-facing surfel, so
    // the threshold changes which surfels use it, never where they land.
    for (const dripThresholdDegrees of [0, 30, 60, 89]) {
      const g = buildFlowGraph(surface, { routing: 'multiple', dripThresholdDegrees });
      for (const i of surfelsWhere(isSlabUnderside)) {
        expect(g.fate[i]).toBe(SurfelFate.drip);
        expect(g.targets[g.offsets[i]]).toBe(landing[i]);
      }
    }
  });

  it('drains a wall evenly over the whole of its bottom edge, not along the edge to a few spots', () => {
    // The plinth's front face, facing +z: under uniform rain, water reaching
    // its foot crosses the bottom edge where it arrives. Running sideways
    // along the edge would gather it into a few strips and leave others dry.
    const plinthHalf = plinth.size[0] / 2;
    const isFront = (i: number) => Math.abs(z(i) - plinthHalf) < 1e-5 && surfels.normals[3 * i + 2] > 0.9999;
    const routed = routeRain(graph, uniformRain(surfels.normals, surfels.areas));
    const strips = new Float64Array(20);
    const strip = (i: number) => Math.min(strips.length - 1, Math.max(0, Math.floor(((x(i) + plinthHalf) / (2 * plinthHalf)) * strips.length)));
    for (let i = 0; i < surfels.count; i++) {
      if (!isFront(i)) continue;
      for (let k = graph.offsets[i]; k < graph.offsets[i + 1]; k++) {
        const j = graph.targets[k];
        if (!isFront(j) && y(j) < y(i)) strips[strip(i)] += routed.accumulated[i] * graph.fractions[k];
      }
    }
    const mean = strips.reduce((sum, w) => sum + w, 0) / strips.length;
    const cv = Math.sqrt(strips.reduce((sum, w) => sum + (w - mean) ** 2, 0) / strips.length) / mean;
    expect(Math.min(...strips) / mean).toBeGreaterThan(0.05);
    expect(cv).toBeLessThan(0.7);
  });
});
