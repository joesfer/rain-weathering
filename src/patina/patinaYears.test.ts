import { describe, expect, it } from 'vitest';
import { findDripLandings } from '../flow/dripLanding.ts';
import { buildFlowGraph, prepareFlowSurface, type FlowGraph } from '../flow/flowGraph.ts';
import { routeRain } from '../flow/routing.ts';
import { createWall, wallScene } from '../mesh/sanityScenes.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import type { Surfels } from '../surfels/surfels.ts';
import { defaultPatinaOptions, runPatina, type PatinaOptions, type PatinaYear } from './patinaYears.ts';

/** The wall's own height, in model units. */
const wallHeight = wallScene.length * Math.sin((wallScene.tiltDegrees * Math.PI) / 180);

interface Wall { surfels: Surfels; graph: FlowGraph; calm: Float64Array; spacing: number }

/** The tilted wall, with rain landing on its top fifth only: the rest is sheltered and wetted from above. */
const walls = new Map<number, Wall>();
function wall(spacing: number): Wall {
  let w = walls.get(spacing);
  if (!w) {
    const mesh = createWall();
    const surfels = sampleSurfels(mesh, { spacing, seed: 1 });
    const radius = NEIGHBOUR_RADIUS_IN_SPACINGS * spacing;
    const nb = buildNeighbourGraph(surfels, radius);
    const graph = buildFlowGraph(prepareFlowSurface({
      count: surfels.count, positions: surfels.positions, normals: surfels.normals,
      neighbourOffsets: nb.offsets, neighbourIndices: nb.indices,
      dripLanding: findDripLandings(mesh, surfels, spacing), neighbourRadius: radius,
    }));
    const calm = new Float64Array(surfels.count);
    for (let i = 0; i < surfels.count; i++) {
      if (heightShare(surfels, i) > 0.8) calm[i] = Math.max(0, surfels.normals[3 * i + 1]);
    }
    w = { surfels, graph, calm, spacing };
    walls.set(spacing, w);
  }
  return w;
}

let bottom: number | undefined;
function heightShare(surfels: Surfels, i: number): number {
  bottom ??= surfels.positions.reduce((lo, v, k) => (k % 3 === 1 ? Math.min(lo, v) : lo), Infinity);
  return (surfels.positions[3 * i + 1] - bottom) / wallHeight;
}

/** The wall stands for half a metre by one metre, with 1 cm rivulets: two spacings of 0.01. */
const wallOptions: PatinaOptions = {
  ...defaultPatinaOptions, realHeightMetres: wallHeight / 2, rivuletWidthMetres: 0.01, wanderLengthMetres: 0.05, windShare: 0,
};

function run(w: Wall, options: PatinaOptions = wallOptions, graph = w.graph): PatinaYear {
  const { surfels: s, calm, spacing } = w;
  return runPatina({ count: s.count, positions: s.positions, normals: s.normals, areas: s.areas, spacing, graph, calmRain: calm }, options);
}

/** Green tracks crossing a level line across the wall's upper face, averaged over three heights and eight seeds. */
function countTracks(w: Wall): number {
  const cells = 500, half = 0.01;
  let total = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const { runoff } = run(w, { ...wallOptions, seed, years: 1 });
    for (const height of [0.6, 0.4, 0.2]) {
      const wet = new Uint8Array(cells);
      for (let i = 0; i < w.surfels.count; i++) {
        if (w.surfels.normals[3 * i + 1] < 0.1 || w.surfels.normals[3 * i + 1] > 0.6) continue;
        if (Math.abs(heightShare(w.surfels, i) - height) * wallHeight > 0.006 || runoff[i] < 0.02) continue;
        const x = w.surfels.positions[3 * i] + 0.5;
        for (let c = Math.max(0, Math.floor((x - half) * cells)); c < Math.min(cells, (x + half) * cells); c++) wet[c] = 1;
      }
      for (let c = 1; c < cells; c++) if (wet[c] && !wet[c - 1]) total++;
    }
  }
  return total / 24;
}

describe('patina years', () => {
  it('sends all of a surfel\'s water one way, and loses none', () => {
    const w = wall(0.02);
    const { graph, routed } = run(w);
    for (let i = 0; i < w.surfels.count; i++) {
      const shares = Array.from(graph.fractions.subarray(graph.offsets[i], graph.offsets[i + 1]));
      if (shares.length) expect(shares.filter((s) => s === 1).length).toBe(1);
      expect(shares.every((s) => s === 0 || s === 1)).toBe(true);
    }
    const pooled = routed.pooled.reduce((a, b) => a + b, 0);
    expect(pooled + routed.leaving).toBeCloseTo(routed.rainTotal, 9);
  });

  it('leaves dry, dark metal between the rivulets where the average wets everything', () => {
    const w = wall(0.01);
    const rain = w.calm.map((c, i) => c * w.surfels.areas[i]);
    const averaged = routeRain(w.graph, rain).accumulated;
    const { routed, colour } = run(w);
    let n = 0, wetAveraged = 0, wetRivulets = 0, dark = 0, green = 0;
    for (let i = 0; i < w.surfels.count; i++) {
      const h = heightShare(w.surfels, i);
      if (w.surfels.normals[3 * i + 1] < 0.1 || h < 0.1 || h > 0.5) continue;
      n++;
      if (averaged[i] > 0) wetAveraged++;
      if (routed.accumulated[i] > 0) wetRivulets++;
      if (colour[i] < 0.1) dark++;
      if (colour[i] > 0.8) green++;
    }
    expect(wetAveraged / n).toBeGreaterThan(0.95);
    expect(wetRivulets / n).toBeLessThan(0.4);
    expect(dark / n).toBeGreaterThan(0.3);
    expect(green / n).toBeGreaterThan(0.1);
  });

  it('keeps the number of tracks when the surfel spacing halves', () => {
    const coarse = countTracks(wall(0.01));
    const fine = countTracks(wall(0.005));
    expect(coarse).toBeGreaterThan(4);
    expect(Math.abs(fine - coarse) / coarse).toBeLessThan(0.15);
  }, 60_000);

  it('greens steadily: no surfel loses colour under steady rain', () => {
    const w = wall(0.02);
    let before: Float32Array | undefined;
    const { surfels: s, graph, calm, spacing } = w;
    runPatina({ count: s.count, positions: s.positions, normals: s.normals, areas: s.areas, spacing, graph, calmRain: calm }, wallOptions, ({ colour }) => {
      if (before) for (let i = 0; i < s.count; i++) expect(colour[i]).toBeGreaterThanOrEqual(before[i] - 1e-6);
      before = colour;
    });
  });
});
