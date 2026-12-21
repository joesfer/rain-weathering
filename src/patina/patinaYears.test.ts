import { describe, expect, it } from 'vitest';
import { findDripLandings } from '../flow/dripLanding.ts';
import { buildFlowGraph, prepareFlowSurface, type FlowGraph } from '../flow/flowGraph.ts';
import { routeRain } from '../flow/routing.ts';
import { createWall, wallScene } from '../mesh/sanityScenes.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import type { Surfels } from '../surfels/surfels.ts';
import { biasFractions, defaultPatinaOptions, runPatina, type PatinaOptions, type PatinaYear } from './patinaYears.ts';

interface Wall { surfels: Surfels; graph: FlowGraph; calm: Float64Array; spacing: number }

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
    for (let i = 0; i < surfels.count; i++) calm[i] = Math.max(0, surfels.normals[3 * i + 1]);
    w = { surfels, graph, calm, spacing };
    walls.set(spacing, w);
  }
  return w;
}

/** The wall's model units are metres: its real height is its own height. */
const wallHeight = wallScene.length * Math.sin((wallScene.tiltDegrees * Math.PI) / 180);
const wallOptions: PatinaOptions = { ...defaultPatinaOptions, realHeightMetres: wallHeight, rivuletWidthMetres: 0.04, windShare: 0, feedback: 2 };

function run(w: Wall, options: PatinaOptions): PatinaYear {
  const { surfels: s, graph, calm, spacing } = w;
  return runPatina({ count: s.count, positions: s.positions, normals: s.normals, areas: s.areas, spacing, graph, calmRain: calm }, options);
}

/**
 * Streaks crossing the band 0.3 to 0.4 up the wall: water per width binned
 * across the wall in 2 cm bins, smoothed, and counted where it rises above
 * its mean plus half its standard deviation.
 */
function countStreaks(w: Wall, washing: Float64Array): number {
  const bins = 50;
  const sum = new Float64Array(bins), n = new Float64Array(bins);
  const p = w.surfels.positions;
  for (let i = 0; i < w.surfels.count; i++) {
    if (Math.abs(p[3 * i + 1] - 0.35) > 0.05) continue;
    const b = Math.min(bins - 1, Math.max(0, Math.floor((p[3 * i] + 0.5) * bins)));
    sum[b] += washing[i];
    n[b]++;
  }
  const raw = Array.from(sum, (v, b) => (n[b] ? v / n[b] : 0));
  const smooth = raw.map((_, b) => 0.25 * raw[Math.max(0, b - 1)] + 0.5 * raw[b] + 0.25 * raw[Math.min(bins - 1, b + 1)]);
  const mean = smooth.reduce((a, b) => a + b, 0) / bins;
  const sd = Math.sqrt(smooth.reduce((a, b) => a + (b - mean) ** 2, 0) / bins);
  let count = 0;
  for (let b = 1; b < bins; b++) if (smooth[b] > mean + 0.5 * sd && smooth[b - 1] <= mean + 0.5 * sd) count++;
  return count;
}

describe('patina years', () => {
  it('routes exactly as without patina when feedback is off', () => {
    const w = wall(0.02);
    const year = run(w, { ...wallOptions, feedback: 0, years: 3 });
    const plain = routeRain(w.graph, w.calm.map((c, i) => c * w.surfels.areas[i]));
    for (let i = 0; i < w.surfels.count; i++) expect(year.washing[i]).toBeCloseTo(plain.accumulated[i] / w.spacing, 9);
  });

  it('keeps every surfel\'s biased shares summing to 1', () => {
    const w = wall(0.02);
    const wet = Float64Array.from({ length: w.surfels.count }, (_, i) => (i * 0.37) % 1);
    const out = new Float64Array(w.graph.fractions.length);
    biasFractions(w.graph, w.surfels.positions, wet, 4, 0.04, out);
    for (let i = 0; i < w.surfels.count; i++) {
      let s = 0;
      for (let k = w.graph.offsets[i]; k < w.graph.offsets[i + 1]; k++) s += out[k];
      if (w.graph.offsets[i + 1] > w.graph.offsets[i]) expect(s).toBeCloseTo(1, 12);
    }
  });

  it('turns sheet flow into streaks', () => {
    const w = wall(0.01);
    const off = run(w, { ...wallOptions, feedback: 0 });
    const on = run(w, wallOptions);
    const cv = (v: Float64Array) => {
      const row = Array.from(v).filter((_, i) => Math.abs(w.surfels.positions[3 * i + 1] - 0.35) < 0.0075);
      const m = row.reduce((a, b) => a + b, 0) / row.length;
      return Math.sqrt(row.reduce((a, b) => a + (b - m) ** 2, 0) / row.length) / m;
    };
    expect(cv(on.washing)).toBeGreaterThan(2 * cv(off.washing));
  }, 60_000);

  it('keeps the streak count when the surfel spacing halves', () => {
    const coarse = countStreaks(wall(0.01), run(wall(0.01), wallOptions).washing);
    const fine = countStreaks(wall(0.005), run(wall(0.005), wallOptions).washing);
    expect(coarse).toBeGreaterThan(3);
    expect(Math.abs(fine - coarse)).toBeLessThanOrEqual(Math.ceil(0.2 * coarse));
  }, 60_000);
});
