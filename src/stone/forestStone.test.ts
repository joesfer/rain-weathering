import { describe, expect, it } from 'vitest';
import { findDripLandings } from '../flow/dripLanding.ts';
import { buildFlowGraph, prepareFlowSurface } from '../flow/flowGraph.ts';
import { createSphere } from '../mesh/sanityScenes.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';
import type { WeatheringInputs } from '../weathering/weatheringInputs.ts';
import { defaultStoneOptions, LOOK_COMPONENTS, stoneLook, weatherStone, type ForestStone, type StoneOptions } from './forestStone.ts';
import { growLichen, lichenKinds } from './lichen.ts';
import { createRandom } from '../random.ts';
import { growMoss, mossSuits, THICKEST } from './moss.ts';
import { shades, type Site } from './site.ts';

/** A ball, open to the sky: rain and light depend only on how far each surfel faces up. */
const balls = new Map<number, WeatheringInputs>();
function ball(spacing: number): WeatheringInputs {
  let inputs = balls.get(spacing);
  if (!inputs) {
    const mesh = createSphere();
    const surfels = sampleSurfels(mesh, { spacing, seed: 1 });
    const radius = NEIGHBOUR_RADIUS_IN_SPACINGS * spacing;
    const nb = buildNeighbourGraph(surfels, radius);
    const graph = buildFlowGraph(prepareFlowSurface({
      ...surfels, neighbourOffsets: nb.offsets, neighbourIndices: nb.indices,
      dripLanding: findDripLandings(mesh, surfels, spacing), neighbourRadius: radius,
    }));
    const up = Float64Array.from({ length: surfels.count }, (_, i) => surfels.normals[3 * i + 1]);
    inputs = { ...surfels, spacing, graph, calmRain: up.map((y) => Math.max(0, y)), skyVisibility: up.map((y) => 0.5 + 0.5 * y) };
    balls.set(spacing, inputs);
  }
  return inputs;
}

/** A ball 60 cm high, so surfels 0.03 apart are 9 mm apart. */
const options: StoneOptions = { ...defaultStoneOptions, realHeightMetres: 0.6 };
const run = (given: Partial<StoneOptions> = {}, spacing = 0.03) => weatherStone(ball(spacing), { ...options, ...given });

/** Share of the area where `test` holds, among surfels where `among` holds. */
function share({ site }: ForestStone, test: (i: number) => boolean, among: (i: number) => boolean = () => true): number {
  let part = 0, whole = 0;
  for (let i = 0; i < site.count; i++) {
    if (!among(i)) continue;
    whole += site.areas[i];
    if (test(i)) part += site.areas[i];
  }
  return part / whole;
}
const mossy = (stone: ForestStone) => share(stone, (i) => stone.moss[i] > 0);

describe('stone in a forest', () => {
  it('grows moss on top and none underneath', () => {
    const stone = run({ shade: shades.damp });
    const up = (i: number) => stone.site.facingUp[i];
    expect(share(stone, (i) => stone.moss[i] > 0, (i) => up(i) > 0.8)).toBeGreaterThan(0.4);
    expect(share(stone, (i) => stone.moss[i] > 0, (i) => up(i) < -0.35)).toBe(0);
    expect(Math.max(...stone.moss)).toBeLessThanOrEqual(THICKEST);
  });

  it('has more moss and less lichen in damp shade than in half shade', () => {
    const damp = run({ shade: shades.damp }), half = run({ shade: shades.half });
    expect(mossy(damp)).toBeGreaterThan(1.1 * mossy(half));
    const lichen = (stone: ForestStone) => share(stone, (i) => stone.lichenAge[i] > 0 && stone.moss[i] === 0);
    expect(lichen(half)).toBeGreaterThan(lichen(damp));
  });

  it('covers the same share of the stone when the surfels are closer together', () => {
    const over = (spacing: number) => [1, 2, 3].reduce((sum, seed) => sum + mossy(run({ seed }, spacing)) / 3, 0);
    expect(Math.abs(over(0.02) / over(0.03) - 1)).toBeLessThan(0.15);
  }, 60_000);

  it('gives the same stone for the same seed', () => {
    expect(stoneLook(run())).toEqual(stoneLook(run()));
    expect(stoneLook(run({ seed: 2 }))).not.toEqual(stoneLook(run()));
  });

  it('carries on from the year before', () => {
    const before = run({ years: 40 }), after = run({ years: 41 });
    let mossy = 0, crusted = 0, lost = 0;
    for (let i = 0; i < before.site.count; i++) {
      if (before.lichenKind[i] >= 0) {
        crusted++;
        expect(after.lichenKind[i]).toBe(before.lichenKind[i]);
      }
      if (before.moss[i] === 0) continue;
      mossy++;
      if (after.moss[i] > 0) continue;
      lost++;
      // Moss only goes where a clump came loose in the last year.
      expect(after.clean[i]).toBe(1);
    }
    expect(mossy).toBeGreaterThan(100);
    expect(crusted).toBeGreaterThan(100);
    expect(lost).toBeLessThan(0.1 * mossy);
  });

  it('leaves clean stone where a clump of moss came loose, and the film grows back', () => {
    const stone = run({ shade: shades.damp });
    const cleaned = (i: number) => stone.clean[i] > 0.9 && stone.moss[i] === 0;
    const mean = (test: (i: number) => boolean) => {
      const picked = Array.from(stone.film.keys()).filter((i) => stone.site.facingUp[i] > 0.5 && test(i));
      expect(picked.length).toBeGreaterThan(10);
      return picked.reduce((sum, i) => sum + stone.film[i], 0) / picked.length;
    };
    expect(mean(cleaned)).toBeLessThan(0.6 * mean((i) => stone.clean[i] < 0.1));
  });

  it('grows powdery lichen on the sides and not on the crown, more with the years', () => {
    const mean = (stone: ForestStone, among: (i: number) => boolean) => {
      const picked = Array.from(stone.powder.keys()).filter(among);
      return picked.reduce((sum, i) => sum + stone.powder[i], 0) / picked.length;
    };
    const old = run({ years: 40 }), young = run({ years: 10 });
    const side = (i: number) => Math.abs(old.site.facingUp[i]) < 0.15, crown = (i: number) => old.site.facingUp[i] > 0.8;
    expect(mean(old, crown)).toBeLessThan(0.02);
    expect(mean(old, side)).toBeGreaterThan(0.2);
    expect(mean(old, side)).toBeGreaterThan(1.5 * mean(young, side));
  });

  it('packs finite values for the display', () => {
    const stone = run(), look = stoneLook(stone);
    expect(look.length).toBe(LOOK_COMPONENTS * stone.site.count);
    expect(look.every(Number.isFinite)).toBe(true);
  });
});

/** A flat square sheet of evenly good ground, 2 mm between surfels, `side` surfels across. */
function flatSheet(side: number, damp: number, hollow: (column: number) => number = () => 0): Site {
  const count = side * side;
  const at = (i: number) => [2 * (i % side), 2 * Math.floor(i / side)];
  const millimetres = (i: number, j: number) => Math.hypot(at(i)[0] - at(j)[0], at(i)[1] - at(j)[1]);
  const offsets = new Uint32Array(count + 1), indices: number[] = [];
  for (let i = 0; i < count; i++) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = (i % side) + dx, y = Math.floor(i / side) + dy;
      if (x >= 0 && x < side && y >= 0 && y < side) indices.push(y * side + x);
    }
    offsets[i + 1] = indices.length;
  }
  const fill = (v: number) => new Float32Array(count).fill(v);
  const lists = { offsets, indices: Uint32Array.from(indices) };
  return {
    count, mats: true, scale: 1, areas: fill(1), squareMetres: 1e-9, near: lists, wide: lists, light: fill(1), landed: new Float64Array(count).fill(1),
    supply: fill(1), facingUp: fill(1), hollow: fill(0).map((_, i) => hollow(i % side)), damp: fill(damp), height: () => 0, millimetres, noise: () => 0,
  };
}

describe('lichen', () => {
  it('spreads as a disc at the speed of its kind', () => {
    const site = flatSheet(101, 0.45), kind = lichenKinds[0];
    const centre = (site.count - 1) / 2, years = 100;
    // Every random number is 0: one spore, of the first kind, in year 3, with the least vigour.
    const { arrival } = growLichen(site, years, () => centre, () => 0);
    let area = 0;
    for (const year of arrival) if (year <= years) area += 4;
    const radius = 0.3 * kind.speed * (years - 3);
    expect(Math.sqrt(area / Math.PI) / radius).toBeGreaterThan(0.9);
    expect(Math.sqrt(area / Math.PI) / radius).toBeLessThan(1.1);
  });
});

describe('moss', () => {
  // A groove 10 mm wide every 60 mm, like the joints of a brick wall, and 20 years.
  const inGroove = (column: number) => column % 30 < 5;
  const grow = (damp: number) => {
    const site = { ...flatSheet(120, damp, (column) => (inGroove(column) ? 4 : 0)), squareMetres: 0.24 ** 2 };
    const random = createRandom(1);
    const { thickness } = growMoss(site, 20, () => Math.floor(random() * site.count), random);
    const covered = (groove: boolean) => {
      const columns = Array.from(thickness.keys()).filter((i) => inGroove(i % 120) === groove);
      return columns.filter((i) => thickness[i] > 0).length / columns.length;
    };
    return { grooves: covered(true), flat: covered(false) };
  };

  it('keeps to the grooves where the stone dries between showers', () => {
    const { grooves, flat } = grow(0.4);
    expect(grooves).toBeGreaterThan(0.05);
    // Cushions wider than the groove spill onto the flat stone beside it.
    expect(flat).toBeLessThan(grooves / 3);
  });

  it('hangs down below good stone, and does not climb above it', () => {
    // An upright sheet, 200 mm high, where only the rows from 80 to 120 mm down suit moss by themselves.
    const row = (i: number) => Math.floor(i / 101);
    const sheet = flatSheet(101, 0.75);
    const good = (i: number) => row(i) >= 40 && row(i) < 60;
    const site = { ...sheet, height: (i: number) => -row(i), facingUp: sheet.facingUp.map((_, i) => (good(i) ? 1 : -0.1)) };
    const { mat } = mossSuits(site);
    const at = (r: number) => mat[r * 101 + 50];
    expect(at(50)).toBeGreaterThan(0.9);
    expect(at(39)).toBe(0);
    expect(at(62)).toBeGreaterThan(0.5);
    expect(at(62)).toBeGreaterThan(at(70));
    expect(at(100)).toBeLessThan(0.05);
  });

  it('spreads over the flat stone where it stays damp', () => {
    expect(grow(0.7).flat).toBeGreaterThan(0.5);
  });
});
