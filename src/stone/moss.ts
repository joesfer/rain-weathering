import { clamp, smoothstep } from '../noise.ts';
import type { Random } from '../random.ts';
import type { Site } from './site.ts';
import { TimeQueue } from './timeQueue.ts';

/**
 * Moss. It grows in two ways, and the damp decides between them:
 *
 * - Cushions, where the stone dries between showers. They start almost only
 *   in joints and hollows, and stay round and small: on a brick wall about 20
 *   years old in England they are 10 to 25 mm wide.
 * - Mats, where the stone stays damp. They start anywhere, creep several
 *   millimetres a year and grow together, as on the shaded Otagi statues.
 *
 * Mats hang on below good stone, so they drape from the head and shoulders of a
 * statue with a ragged lower edge, as on small stone statues in Japan.
 *
 * Both are one layer with one thickness, and their speeds add up, so cushions
 * turn into mats as the stone gets damper. Clumps come loose, more often on
 * steep stone, and leave clean stone for the moss to creep back over.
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

/** Places where moss could start, per m² per year. Set from the number of cushions in the joints of the brick wall. */
const STARTS = 180;
/** Share of the starts that take on good stone with no hollow: cushions, counted on the bricks of that wall, and mats, by eye. */
const CUSHIONS_ON_OPEN_STONE = 0.03;
const MATS_ON_OPEN_STONE = 0.15;
/** Bare stone takes this many years to hold its first moss. */
const FIRST_YEARS = 3;
/** Fastest creep of the edge, in mm per year: mats cover suitable stone in 20 to 30 years, cushions reach 25 mm across in 20. */
const MAT_CREEP = 9;
const CUSHION_CREEP = 0.9;
/** Fastest thickening, in mm per year, and the greatest thickness, in mm. A cushion thickens faster than its edge moves, so it is a steep dome. */
const MAT_THICKENING = 3.2;
const CUSHION_THICKENING = 1.1;
/** Mats are thin enough for the carving to show through, by eye on an 80 cm statue. Only the cushions of open places stand higher. */
const THICKEST_MAT = 4;
export const THICKEST = 14;
const FIRST_THICKNESS = 1.2;
/** Moss does not take where stone suits both ways of growing less than this. */
const POOREST = 0.12;
/** Chances for a clump to come loose, per m² of moss per year; about a third succeed on level stone, all on upright stone. */
const LOOSENINGS = 14;

/** How well moss does on every surfel, 0 to 1, as mats and as cushions. */
export function mossSuits(site: Site): { mat: Float32Array; cushion: Float32Array } {
  const mat = new Float32Array(site.count), cushion = new Float32Array(site.count);
  for (let i = 0; i < site.count; i++) {
    const up = site.facingUp[i];
    const damp = site.damp[i] + 0.10 * site.noise(i, 0.05, 31) + 0.05 * site.noise(i, 0.02, 32);
    // Litter and spores settle on stone that faces up, and in hollows unless they face down.
    const holds = clamp(smoothstep(-0.1, 0.65, up) + 0.3 * clamp(site.hollow[i] / 3, 0, 1) * smoothstep(-0.35, 0.1, up), 0, 1);
    const rained = 0.15 + 0.85 * smoothstep(0.02, 0.35, site.landed[i]);
    const place = smoothstep(0.02, 0.2, site.light[i]) * holds * rained;
    mat[i] = site.mats ? smoothstep(0.52, 0.68, damp) * place : 0;
    cushion[i] = smoothstep(0.15, 0.45, damp) * place;
  }
  if (site.mats) drape(site, mat);
  return { mat, cushion };
}

/** How far moss hangs down below good stone before it gives out, in mm. By eye. */
const DRAPES_MM = 30;

/** Lets mats hang down from good stone. From the top down, so each surfel passes on what it got from above. */
function drape(site: Site, mat: Float32Array): void {
  const reach = mat.map((_, i) => {
    const ragged = clamp(0.55 + 0.9 * site.noise(i, 0.045, 81) + 0.5 * site.noise(i, 0.015, 82), 0.12, 2);
    return 2 + DRAPES_MM * ragged * smoothstep(-0.55, 0, site.facingUp[i]);
  });
  const downwards = Array.from(mat.keys()).sort((a, b) => site.height(b) - site.height(a));
  for (const i of downwards) {
    for (let k = site.near.offsets[i]; k < site.near.offsets[i + 1]; k++) {
      const j = site.near.indices[k];
      if (site.height(j) < site.height(i)) mat[j] = Math.max(mat[j], mat[i] * Math.exp(-site.millimetres(i, j) / reach[j]));
    }
  }
}

/** How well a surfel catches the first shoots, 0 to 1: grit and water gather where the stone around stands higher. */
export function foothold(site: Site, i: number): number {
  return smoothstep(0.5, 3, site.hollow[i]);
}

export function growMoss(site: Site, years: number, randomSurfel: () => number, random: Random): Moss {
  const { count, near } = site;
  const { mat, cushion } = mossSuits(site);
  const suits = (i: number) => Math.max(mat[i], cushion[i]) >= POOREST;
  const thickness = new Float32Array(count);
  const cleared = new Float32Array(count).fill(-Infinity);
  const most = new Float32Array(count);
  const thickest = site.mats ? THICKEST_MAT : THICKEST;
  for (let i = 0; i < count; i++) {
    const uneven = 0.65 + 0.35 * site.noise(i, 0.05, 11) + 0.25 * site.noise(i, 0.018, 12);
    most[i] = clamp(thickest * Math.max(mat[i] * uneven, cushion[i]) + 1, 1, thickest);
  }

  const queue = new TimeQueue<number>();
  const creepFrom = (i: number, time: number) => {
    for (let k = near.offsets[i]; k < near.offsets[i + 1]; k++) {
      const j = near.indices[k];
      if (thickness[j] > 0 || !suits(j)) continue;
      const speed = MAT_CREEP * mat[j] * (1 + 0.7 * site.noise(j, 0.02, 3)) + CUSHION_CREEP * cushion[j];
      queue.push(time + site.millimetres(i, j) / speed, j);
    }
  };

  for (let year = 1; year <= years; year++) {
    if (year > FIRST_YEARS) {
      for (let k = 0; k < STARTS * site.squareMetres; k++) {
        const i = randomSurfel();
        const caught = foothold(site, i);
        const takes = Math.max(mat[i] * MATS_ON_OPEN_STONE, cushion[i] * Math.max(CUSHIONS_ON_OPEN_STONE, caught));
        if (random() < takes) queue.push(year - 1 + random(), i);
      }
      for (let k = 0; k < LOOSENINGS * site.squareMetres; k++) {
        const i = randomSurfel();
        if (thickness[i] > 2.5 && random() < 1 - 0.65 * clamp(site.facingUp[i], 0, 1)) loosen(i, year);
      }
    }
    while (queue.next <= year) {
      const time = queue.next, i = queue.pop();
      // A clump that came loose after this step was planned takes its own time to grow back.
      if (thickness[i] > 0 || !suits(i) || time < cleared[i]) continue;
      thickness[i] = FIRST_THICKNESS;
      creepFrom(i, time);
    }
    for (let i = 0; i < count; i++) {
      if (thickness[i] > 0) thickness[i] += (MAT_THICKENING * mat[i] + CUSHION_THICKENING * cushion[i]) * clamp(1 - thickness[i] / most[i], 0, 1);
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
