import type { Random } from '../random.ts';
import { clamp, smoothstep, type Site } from './site.ts';
import { TimeQueue } from './timeQueue.ts';

/**
 * Moss. It starts at random where stone is damp, lit and faces up, creeps
 * outwards from its edge, and thickens into cushions. Clumps come loose, more
 * often on steep stone, and leave clean stone for the moss to creep back over.
 *
 * Thick moss holds water, which would keep it damper. That was tried and left
 * out: the moss grew about half as thick again and covered the same area.
 */
export interface Moss {
  /** Thickness on each surfel, in mm; 0 where there is none. */
  readonly thickness: Float32Array;
  /** Year a clump last came loose from each surfel, or -Infinity. */
  readonly cleared: Float32Array;
}

/** Places where moss could start, per m² per year. Set by eye. */
const STARTS = 28;
/** Bare stone takes this many years to hold its first moss. */
const FIRST_YEARS = 3;
/** Fastest creep of the edge, in mm per year. Set so that suitable stone is covered in 20 to 30 years. */
const CREEP = 9;
/** Fastest thickening, in mm per year, and the greatest thickness, in mm. */
const THICKENING = 3.2;
export const THICKEST = 26;
const FIRST_THICKNESS = 1.2;
/** Moss does not take where `mossSuits` is below this. */
const POOREST = 0.12;
/** Chances for a clump to come loose, per m² of moss per year; about a third succeed on level stone, all on upright stone. */
const LOOSENINGS = 40;

/** How well moss does on every surfel, 0 to 1. */
export function mossSuits(site: Site): Float32Array {
  const suits = new Float32Array(site.count);
  for (let i = 0; i < site.count; i++) {
    const up = site.facingUp[i];
    const damp = site.damp[i] + 0.17 * site.noise(i, 0.07, 31) + 0.12 * site.noise(i, 0.02, 32) + 0.1 * site.noise(i, 0.012, 33);
    // Litter and spores settle on stone that faces up, and in hollows unless they face down.
    const holds = clamp(smoothstep(-0.1, 0.65, up) + 0.3 * clamp(site.hollow[i] / 3, 0, 1) * smoothstep(-0.35, 0.1, up), 0, 1);
    const rained = 0.15 + 0.85 * smoothstep(0.02, 0.35, site.landed[i]);
    suits[i] = smoothstep(0.4, 0.75, damp) * smoothstep(0.02, 0.2, site.light[i]) * holds * rained;
  }
  return suits;
}

export function growMoss(site: Site, years: number, randomSurfel: () => number, random: Random): Moss {
  const { count, near } = site;
  const suits = mossSuits(site);
  const thickness = new Float32Array(count);
  const cleared = new Float32Array(count).fill(-Infinity);
  const most = new Float32Array(count);
  for (let i = 0; i < count; i++) most[i] = clamp(THICKEST * suits[i] * (0.65 + 0.35 * site.noise(i, 0.05, 11) + 0.25 * site.noise(i, 0.018, 12)) + 1, 1, THICKEST);

  const queue = new TimeQueue<number>();
  const creepFrom = (i: number, time: number) => {
    for (let k = near.offsets[i]; k < near.offsets[i + 1]; k++) {
      const j = near.indices[k];
      if (thickness[j] > 0 || suits[j] < POOREST) continue;
      queue.push(time + site.millimetres(i, j) / (CREEP * suits[j] * (1 + 0.7 * site.noise(j, 0.02, 3))), j);
    }
  };

  for (let year = 1; year <= years; year++) {
    if (year > FIRST_YEARS) {
      for (let k = 0; k < STARTS * site.squareMetres; k++) {
        const i = randomSurfel();
        if (random() < suits[i]) queue.push(year - 1 + random(), i);
      }
      for (let k = 0; k < LOOSENINGS * site.squareMetres; k++) {
        const i = randomSurfel();
        if (thickness[i] > 5 && random() < 1 - 0.65 * clamp(site.facingUp[i], 0, 1)) loosen(i, year);
      }
    }
    while (queue.next <= year) {
      const time = queue.next, i = queue.pop();
      // A clump that came loose after this step was planned takes its own time to grow back.
      if (thickness[i] > 0 || suits[i] < POOREST || time < cleared[i]) continue;
      thickness[i] = FIRST_THICKNESS;
      creepFrom(i, time);
    }
    for (let i = 0; i < count; i++) {
      if (thickness[i] > 0) thickness[i] += THICKENING * suits[i] * clamp(1 - thickness[i] / most[i], 0, 1);
    }
  }
  return { thickness, cleared };

  /** Clears a ragged clump 2 to 5 cm in radius around surfel `centre`; the moss around it creeps back. */
  function loosen(centre: number, year: number): void {
    const radius = 18 + 35 * random() ** 2;
    const reached = [centre], seen = new Set(reached), rim: number[] = [];
    for (let r = 0; r < reached.length; r++) {
      const i = reached[r];
      if (site.millimetres(centre, i) > radius * (1 + 0.45 * site.noise(i, 0.012, 60 + year))) {
        if (thickness[i] > 0) rim.push(i);
        continue;
      }
      if (thickness[i] > 0) {
        thickness[i] = 0;
        cleared[i] = year;
      }
      for (let k = near.offsets[i]; k < near.offsets[i + 1]; k++) {
        const j = near.indices[k];
        if (!seen.has(j)) {
          seen.add(j);
          reached.push(j);
        }
      }
    }
    for (const i of rim) creepFrom(i, year);
  }
}
