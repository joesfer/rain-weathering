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

/** The wall stands for half a metre by one metre, with 1 cm rivulets: two spacings of 0.01. The rivulets stay in place. */
const wallOptions: PatinaOptions = {
  ...defaultPatinaOptions, realHeightMetres: wallHeight / 2, rivuletWidthMetres: 0.01, wanderLengthMetres: 0.05, windShare: 0, yearsToShift: Infinity,
};

function run(w: Wall, options: PatinaOptions = wallOptions, onYear?: (year: PatinaYear) => void): PatinaYear {
  const { surfels: s, graph, calm, spacing } = w;
  return runPatina({
    count: s.count, positions: s.positions, normals: s.normals, areas: s.areas, spacing, graph, skyVisibility: new Float64Array(s.count).fill(0.5), calmRain: calm,
  }, options, onYear);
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

  it('leaves dry, sooty metal between green rivulets, where the average wets everything', () => {
    const w = wall(0.01);
    const rain = w.calm.map((c, i) => c * w.surfels.areas[i]);
    const averaged = routeRain(w.graph, rain).accumulated;
    const { routed, runoff, layers } = run(w, { ...wallOptions, unevenness: 0 });
    let n = 0, wetAveraged = 0, wetRivulets = 0;
    const track = { count: 0, green: 0, soot: 0 }, between = { count: 0, green: 0, soot: 0 };
    for (let i = 0; i < w.surfels.count; i++) {
      const h = heightShare(w.surfels, i);
      if (w.surfels.normals[3 * i + 1] < 0.1 || h < 0.1 || h > 0.5) continue;
      n++;
      if (averaged[i] > 0) wetAveraged++;
      if (routed.accumulated[i] > 0) wetRivulets++;
      const group = runoff[i] > 0.1 ? track : runoff[i] === 0 ? between : undefined;
      if (!group) continue;
      group.count++;
      group.green += layers.green[i];
      group.soot += layers.soot[i];
    }
    expect(wetAveraged / n).toBeGreaterThan(0.95);
    expect(wetRivulets / n).toBeLessThan(0.4);
    expect(track.count / n).toBeGreaterThan(0.1);
    expect(between.count / n).toBeGreaterThan(0.2);
    expect(track.green / track.count).toBeGreaterThan(10 * (between.green / between.count));
    expect(track.soot / track.count).toBeLessThan(0.2 * (between.soot / between.count));
  });

  it('keeps the number of tracks when the surfel spacing halves', () => {
    const coarse = countTracks(wall(0.01));
    const fine = countTracks(wall(0.005));
    expect(coarse).toBeGreaterThan(4);
    expect(Math.abs(fine - coarse) / coarse).toBeLessThan(0.15);
  }, 60_000);

  it('moves the rivulets a little at a time', () => {
    const w = wall(0.01);
    const wet: Uint8Array[] = [];
    run(w, { ...wallOptions, yearsToShift: 20, years: 26 }, ({ year, routed }) => {
      if (year === 5 || year === 6 || year === 26) wet.push(Uint8Array.from(routed.accumulated, (q) => (q > 0 ? 1 : 0)));
    });
    /** Share of the surfels wet in the first five years that are still wet. */
    const kept = (later: Uint8Array) => later.reduce((n, v, i) => n + v * wet[0][i], 0) / wet[0].reduce((a, b) => a + b, 0);
    expect(kept(wet[1])).toBeLessThan(0.98);
    expect(kept(wet[1])).toBeGreaterThan(kept(wet[2]));
  });

  it('corrodes the metal at the average rate however uneven it is', () => {
    const w = wall(0.02);
    const mean = (unevenness: number) => {
      const { layers } = run(w, { ...wallOptions, unevenness });
      // The top fifth is washed evenly, so its mean green follows the mean rate.
      let sum = 0, total = 0, low = Infinity, high = 0;
      for (let i = 0; i < w.surfels.count; i++) {
        sum += layers.green[i] * w.surfels.areas[i];
        total += w.surfels.areas[i];
        if (w.calm[i] > 0) { low = Math.min(low, layers.green[i]); high = Math.max(high, layers.green[i]); }
      }
      return { mean: sum / total, spread: high / low };
    };
    const even = mean(0), uneven = mean(0.85);
    expect(Math.abs(uneven.mean / even.mean - 1)).toBeLessThan(0.15);
    expect(uneven.spread).toBeGreaterThan(3 * even.spread);
  });
});
