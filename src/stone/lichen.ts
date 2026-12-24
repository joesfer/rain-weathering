import { clamp, smoothstep } from '../noise.ts';
import type { Random } from '../random.ts';
import type { Site } from './site.ts';
import { TimeQueue } from './timeQueue.ts';

/**
 * Crusts of lichen. Colonies start at random times and places, and each
 * spreads as a disc at its own speed. Where two meet, the first to arrive
 * keeps the ground.
 *
 * Nothing a lichen does changes where it can live, so the years need no
 * stepping: the year each surfel is reached is a shortest-path problem over
 * the surfels (Dijkstra 1959), with distance over speed as the length.
 * Desbenoit et al. (2004) grow lichens by adding particles at random instead,
 * which gives finer edges but no years. Here the display roughens the edges.
 */

export interface LichenKind {
  /** Speed of the rim, in mm per year. */
  readonly speed: number;
  /** Range of dampness it lives in. */
  readonly damp: readonly [number, number];
  /** Share of the sky it needs, or null for a kind that lives out of the rain. */
  readonly light: number | null;
  /** Share of the spores. */
  readonly share: number;
  /** Look: 0 grey-green to 1 chalky white. */
  readonly pale: number;
  /** Look: 1 for ochre. */
  readonly warm: number;
}

/**
 * Four generic kinds, not named species. Measured crusts spread by about 0.3
 * to 0.9 mm a year in British Columbia, Switzerland and Wales (Armstrong & Bradwell 2010).
 */
export const lichenKinds: readonly LichenKind[] = [
  { speed: 0.55, damp: [0.18, 0.75], light: 0.3, share: 0.42, pale: 1, warm: 0 },
  { speed: 0.9, damp: [0.25, 0.85], light: 0.2, share: 0.26, pale: 0, warm: 0 },
  { speed: 0.3, damp: [0.12, 0.6], light: 0.38, share: 0.16, pale: 0.5, warm: 1 },
  { speed: 0.7, damp: [0.1, 0.5], light: null, share: 0.16, pale: 0.9, warm: 0 },
];

export interface Lichen {
  /** Year each surfel was reached, or Infinity. */
  readonly arrival: Float32Array;
  /** Index into `lichenKinds`, or -1. */
  readonly kind: Int8Array;
}

/** Spores that land and could take, per m² per year. Set by eye. */
const SPORES = 90;
/** The first crusts are too small to see for about this many years. */
const FIRST_YEARS = 3;
/** Slower than this, in mm per year, a crust stops. */
const SLOWEST = 0.05;

/** How well a kind does on a surfel, from 0 to about 1.8. Crusts do best where the stone sticks out. */
export function lichenSuits(site: Site, i: number, kind: LichenKind): number {
  const damp = site.damp[i], [driest, wettest] = kind.damp;
  const water = smoothstep(driest - 0.08, driest + 0.08, damp) * (1 - smoothstep(wettest - 0.12, wettest + 0.12, damp));
  const proud = 1 + 0.8 * clamp(-site.hollow[i] / 2.5, -1, 1);
  const place = kind.light === null
    ? 0.5 * (1 - smoothstep(0.05, 0.2, site.landed[i]))
    : smoothstep(0.4 * kind.light, 1.3 * kind.light, site.light[i]) * (0.1 + 0.9 * smoothstep(0.05, 0.5, site.landed[i]));
  return water * proud * place;
}

export function growLichen(site: Site, years: number, randomSurfel: () => number, random: Random): Lichen {
  const { count, near } = site;
  const arrival = new Float32Array(count).fill(Infinity);
  const kind = new Int8Array(count).fill(-1);
  const queue = new TimeQueue<{ surfel: number; kind: number; vigour: number }>();

  const perYear = SPORES * site.squareMetres;
  for (let spore = 0; spore < perYear * years; spore++) {
    const surfel = randomSurfel();
    let k = 0;
    for (let r = random(); k < lichenKinds.length - 1 && r >= lichenKinds[k].share; k++) r -= lichenKinds[k].share;
    const patchy = 0.4 + 0.6 * clamp(0.5 + site.noise(surfel, 0.12, 40), 0, 1);
    if (random() > lichenSuits(site, surfel, lichenKinds[k]) * patchy) continue;
    // Most colonies stay small and a few do well.
    // Spores land in the order they are drawn, so more years only add to the end.
    queue.push(FIRST_YEARS + (spore + random()) / perYear, { surfel, kind: k, vigour: 0.3 + 1.1 * random() ** 2 });
  }

  while (queue.next <= years) {
    const time = queue.next;
    const { surfel: i, kind: k, vigour } = queue.pop();
    if (kind[i] >= 0) continue;
    kind[i] = k;
    arrival[i] = time;
    for (let e = near.offsets[i]; e < near.offsets[i + 1]; e++) {
      const j = near.indices[e];
      if (kind[j] >= 0) continue;
      const speed = lichenKinds[k].speed * vigour * Math.min(1, 1.5 * lichenSuits(site, j, lichenKinds[k])) * (1 + 0.45 * site.noise(j, 0.009, 7));
      if (speed > SLOWEST) queue.push(time + site.millimetres(i, j) / speed, { surfel: j, kind: k, vigour });
    }
  }
  return { arrival, kind };
}
