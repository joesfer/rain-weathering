import { describe, expect, it } from 'vitest';
import { createCone, createRodIntoCylinder, createSphere, sphereScene, type RodVariant } from '../mesh/sanityScenes.ts';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import type { Surfels } from '../surfels/surfels.ts';
import { findDripLandings } from './dripLanding.ts';
import { buildFlowGraph, prepareFlowSurface, SurfelFate, type FlowGraph } from './flowGraph.ts';
import { routeRain, uniformRain, type RoutedWater } from './routing.ts';

/**
 * Flow on scenes whose answer is known by hand (src/mesh/sanityScenes.ts).
 * Tests marked `it.fails` record a known defect: they assert the correct
 * behaviour, fail today, and vitest reports them when they start passing, so
 * whoever fixes the defect turns them into plain tests.
 */

const spacing = 0.02;

interface Scene {
  readonly surfels: Surfels;
  readonly landing: Int32Array;
  readonly graph: FlowGraph;
  readonly rain: Float64Array;
  readonly routed: RoutedWater;
}

const scenes = new Map<string, Scene>();

function scene(name: string, create: () => TriangleMesh): Scene {
  let s = scenes.get(name);
  if (!s) {
    const mesh = create();
    const surfels = sampleSurfels(mesh, { spacing, seed: 1 });
    const radius = NEIGHBOUR_RADIUS_IN_SPACINGS * spacing;
    const neighbours = buildNeighbourGraph(surfels, radius);
    const landing = findDripLandings(mesh, surfels, spacing);
    const graph = buildFlowGraph(prepareFlowSurface({
      count: surfels.count,
      positions: surfels.positions,
      normals: surfels.normals,
      neighbourOffsets: neighbours.offsets,
      neighbourIndices: neighbours.indices,
      dripLanding: landing,
      neighbourRadius: radius,
    }));
    const rain = uniformRain(surfels.normals, surfels.areas);
    s = { surfels, landing, graph, rain, routed: routeRain(graph, rain) };
    scenes.set(name, s);
  }
  return s;
}

const sphere = () => scene('sphere', createSphere);

/**
 * Water crossing the horizontal plane y = height downwards, summed into
 * `sectors` equal sectors of azimuth round the y axis. `accept` filters the
 * crossing points by horizontal radius.
 */
function flowAcross(s: Scene, routed: RoutedWater, height: number, sectors: number, accept = (_radius: number) => true): Float64Array {
  const { graph: g, surfels: { positions: p } } = s;
  const flux = new Float64Array(sectors);
  for (let i = 0; i < g.fate.length; i++) {
    if (g.fate[i] !== SurfelFate.flow || !(p[3 * i + 1] > height)) continue;
    for (let k = g.offsets[i]; k < g.offsets[i + 1]; k++) {
      const j = g.targets[k];
      if (p[3 * j + 1] > height) continue;
      const t = (p[3 * i + 1] - height) / (p[3 * i + 1] - p[3 * j + 1]);
      const x = p[3 * i] + t * (p[3 * j] - p[3 * i]);
      const z = p[3 * i + 2] + t * (p[3 * j + 2] - p[3 * i + 2]);
      if (!accept(Math.hypot(x, z))) continue;
      const sector = Math.min(sectors - 1, Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * sectors));
      flux[sector] += routed.accumulated[i] * g.fractions[k];
    }
  }
  return flux;
}

const mean = (v: ArrayLike<number>) => Array.from(v).reduce((a, b) => a + b, 0) / v.length;
function coefficientOfVariation(v: ArrayLike<number>): number {
  const m = mean(v);
  return Math.sqrt(mean(Array.from(v, (x) => (x - m) ** 2))) / m;
}

/** Largest sideways distance from a dripping surfel to its landing surfel, in spacings. */
function widestDripSnap(s: Scene): number {
  const { graph: g, landing, surfels: { positions: p } } = s;
  let widest = 0;
  for (let i = 0; i < g.fate.length; i++) {
    if (g.fate[i] !== SurfelFate.drip) continue;
    const j = landing[i];
    widest = Math.max(widest, Math.hypot(p[3 * j] - p[3 * i], p[3 * j + 2] - p[3 * i + 2]));
  }
  return widest / spacing;
}

describe('flow on a sphere', { timeout: 30_000 }, () => {
  const polar = (s: Scene, i: number) =>
    Math.acos((s.surfels.positions[3 * i + 1] - sphereScene.center[1]) / sphereScene.radius);

  it('catches the rain on its horizontal cross-section and sends all of it off the mesh', () => {
    const s = sphere();
    expect(s.routed.rainTotal).toBeCloseTo(Math.PI, 1);
    expect(s.routed.leaving / s.routed.rainTotal).toBeCloseTo(1, 9);
  });

  it('drips only where the surface faces down by more than the drip threshold', () => {
    const s = sphere();
    for (let i = 0; i < s.graph.fate.length; i++) {
      if (s.graph.fate[i] === SurfelFate.dripOffMesh) expect(polar(s, i)).toBeGreaterThan((135 * Math.PI) / 180 - 0.01);
    }
  });

  it('carries water from a point straight down its meridian', () => {
    // Measured 2026-12-20: median 0.8, worst 3 spacings over 40 sources.
    const s = sphere();
    const { positions: p } = s.surfels;
    const ring = sphereScene.center[1] + Math.cos((80 * Math.PI) / 180);
    const sources: number[] = [];
    for (let i = 0; i < s.graph.fate.length; i++) if (Math.abs(polar(s, i) - (25 * Math.PI) / 180) < 0.01) sources.push(i);
    expect(sources.length).toBeGreaterThan(20);
    const drifts: number[] = [];
    for (const source of sources.slice(0, 40)) {
      const rain = new Float64Array(s.graph.fate.length);
      rain[source] = 1;
      const routed = routeRain(s.graph, rain);
      const sectors = 3600;
      const flux = flowAcross(s, routed, ring, sectors);
      const start = Math.atan2(p[3 * source + 2], p[3 * source]);
      let sum = 0, weight = 0;
      flux.forEach((w, k) => {
        const angle = ((k + 0.5) / sectors) * 2 * Math.PI - Math.PI;
        sum += w * Math.atan2(Math.sin(angle - start), Math.cos(angle - start));
        weight += w;
      });
      drifts.push((Math.abs(sum / weight) * Math.sin((80 * Math.PI) / 180)) / spacing);
    }
    drifts.sort((a, b) => a - b);
    expect(drifts[drifts.length >> 1]).toBeLessThan(2);
  });

  // Known defect: on steep ground the adaptive routing sends nearly all water
  // to one neighbour, and paths over random surfels merge into threads with
  // dry stripes between them. Measured 2026-12-20 at polar 80°, sectors 4.3
  // spacings wide: coefficient of variation 0.38 (exact routing along the
  // meridians would give 0.09, the sampling noise of the rain alone).
  it.fails('spreads the water evenly round the sphere, without stripes', () => {
    const s = sphere();
    const flux = flowAcross(s, s.routed, sphereScene.center[1] + Math.cos((80 * Math.PI) / 180), 72);
    expect(mean(flux) / ((Math.PI * Math.sin((80 * Math.PI) / 180) ** 2) / 72)).toBeCloseTo(1, 1);
    expect(coefficientOfVariation(flux)).toBeLessThan(0.2);
  });
});

describe('flow on a cone', { timeout: 30_000 }, () => {
  it('runs a steep cone\'s water off the base edge', () => {
    const s = scene('cone-2', () => createCone(2));
    expect(s.routed.leaving / s.routed.rainTotal).toBeCloseTo(1, 9);
  });

  // Known defect: where the sides meet the base at less than 60°, the edge
  // counts as the two faces of a thin part, so water can't wrap round it and
  // pools along it. Measured 2026-12-20 on a 45° cone: all of the rain pools.
  it.fails('runs a 45° cone\'s water off the base edge', () => {
    const s = scene('cone-1', () => createCone(1));
    expect(s.routed.leaving / s.routed.rainTotal).toBeGreaterThan(0.99);
  });
});

describe('flow on a rod pushed into a cylinder', { timeout: 30_000 }, () => {
  const rod = (variant: RodVariant) => scene(`rod-${variant}`, () => createRodIntoCylinder(variant));
  const onWall = (radius: number) => Math.abs(radius - 1) < 0.02;

  it.each(['towards', 'away', 'joined'] as const)('runs the top cap\'s water down the far side of the wall evenly (%s)', (variant) => {
    const s = rod(variant);
    const sectors = 72;
    const flux = flowAcross(s, s.routed, 0.8, sectors, onWall);
    // The half of the wall facing away from the rod: 1/2 per unit length.
    const far = mean(flux.slice(sectors / 4, (3 * sectors) / 4)) * (sectors / (2 * Math.PI));
    expect(far).toBeGreaterThan(0.45);
    expect(far).toBeLessThan(0.55);
  });

  it.each(['towards', 'joined'] as const)('lands every drip near where its drop hits (%s)', (variant) => {
    expect(widestDripSnap(rod(variant))).toBeLessThan(2);
  });

  // Known defect: the part of the rod inside the cylinder drips inside a
  // closed solid; the drop hits the inside of the bottom cap, which faces
  // away from it, and the landing search widens until it finds any surfel
  // facing up, however far. Measured 2026-12-20: 141 drips, 32 spacings away.
  // On the Utah teapot the same thing sends the lid's water, which runs into
  // the gap round the lid, to the handle and spout roots.
  it.fails('lands every drip near where its drop hits (away)', () => {
    expect(widestDripSnap(rod('away'))).toBeLessThan(2);
  });
});
