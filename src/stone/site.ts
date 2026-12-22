import type { FlowGraph } from '../flow/flowGraph.ts';
import { routeRain } from '../flow/routing.ts';
import { meanRain, unitsPerMetre } from '../patina/patinaYears.ts';
import { smoothNoise } from '../patina/rivulets.ts';
import { surfelsWithin, type SurfelLists } from '../surfels/surfelsWithin.ts';

/**
 * What growth on a stone in a forest depends on, for every surfel: how much
 * of the time it is damp, how much light and rain it gets, and its shape.
 *
 * The stone soaks water sideways, so the water running past is the flow
 * graph's average, not the separate rivulets that run on metal.
 *
 * A canopy is modelled only as calmer rain and slower drying. Dripping
 * branches and gaps between the trees are left out.
 */

/** How fast stone dries in one kind of shade. Set by eye against the Otagi statues (see `forestStone.ts`). */
export interface Shade {
  /** Water that evaporates per day from stone under an open sky, in mm. */
  readonly dryingPerDay: number;
  /** Share of that drying which stops where the stone sees no sky, 0 to 1. */
  readonly skyShare: number;
  /** Share of the rain that is driven by wind, 0 to 1. */
  readonly windShare: number;
  readonly daysBetweenShowers: number;
  /** Whether the mosses that grow as mats live here. They need shelter from sun and wind; cushions don't. */
  readonly mats: boolean;
}

export type ShadeName = 'damp' | 'half' | 'open';

export const shades: Readonly<Record<ShadeName, Shade>> = {
  damp: { dryingPerDay: 0.36, skyShare: 0.4, windShare: 0.15, daysBetweenShowers: 4, mats: true },
  half: { dryingPerDay: 0.5, skyShare: 0.5, windShare: 0.15, daysBetweenShowers: 4, mats: true },
  /** An exposed garden wall in England: as much wind as the copper gets, and rain on 135 days a year (Met Office, 1991-2020). */
  open: { dryingPerDay: 0.8, skyShare: 0.8, windShare: 0.5, daysBetweenShowers: 2.75, mats: false },
};

export interface StoneInputs {
  readonly count: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly areas: Float32Array;
  readonly spacing: number;
  readonly graph: FlowGraph;
  /** Share of the sky each surfel sees, 0 to 1. */
  readonly skyVisibility: ArrayLike<number>;
  /** Calm rain per unit area per unit intensity, one per surfel. */
  readonly calmRain: ArrayLike<number>;
  /** Wind-driven rain per unit area, `directions` values per surfel, surfel after surfel. */
  readonly windRain?: ArrayLike<number>;
  readonly directions?: number;
}

export interface Site {
  readonly count: number;
  readonly mats: boolean;
  /** Model units per metre. */
  readonly scale: number;
  readonly areas: Float32Array;
  /** Total area, in m². */
  readonly squareMetres: number;
  /** Surfels within 2.2 spacings, which growth spreads between. */
  readonly near: SurfelLists;
  /** Surfels within 2 cm, or 3 spacings if that is more. */
  readonly wide: SurfelLists;
  /** Share of the sky seen, 0 to 1. */
  readonly light: Float32Array;
  /** Rain landing per unit area, as a share of the rain on open level ground. */
  readonly landed: Float64Array;
  /** Rain that lands or runs past in one shower, in mm over the surfel. */
  readonly supply: Float32Array;
  /** Upward part of the normal averaged over 2 cm: 1 level, 0 upright, -1 facing down. */
  readonly facingUp: Float32Array;
  /** How far the stone within 2 cm stands above the surfel, on average, in mm. Negative where the surfel sticks out. */
  readonly hollow: Float32Array;
  /** Share of the time the surfel is damp, 0 to 1. */
  readonly damp: Float32Array;
  /** Height of a surfel, in model units. */
  height(i: number): number;
  /** Distance between two surfels, in mm. */
  millimetres(i: number, j: number): number;
  /** Smooth noise from -1 to 1 at a surfel, with bumps `size` metres wide. */
  noise(i: number, size: number, seed: number): number;
}

const SHOWER_MM = 10;
/** Water that level stone holds in its pores and as a film, in mm. Upright stone holds less than half. */
const STONE_HOLDS_MM = 0.65;
const POND_HOLDS_MM = 2;
/** Extra water held where the surroundings stand 2 mm or more above the surfel. */
const HOLLOW_HOLDS_MM = 0.8;
/** Share of the time forest air alone keeps stone damp. */
const HUMID_AIR = 0.12;
/** Water rises from the ground into the foot of the stone, and fades over about this height, in metres. */
const RISING_DAMP_METRES = 0.12;
const NEIGHBOURHOOD_METRES = 0.02;

export function surveySite(inputs: StoneInputs, realHeightMetres: number, shade: Shade): Site {
  const { count, positions: p, normals: n, areas, spacing, graph, skyVisibility } = inputs;
  const scale = unitsPerMetre(p, count, realHeightMetres);
  const near = surfelsWithin(p, n, count, 2.2 * spacing);
  const wide = surfelsWithin(p, n, count, Math.max(NEIGHBOURHOOD_METRES * scale, 3 * spacing));
  const average = (values: ArrayLike<number>, lists: SurfelLists) => averageOver(values, areas, lists);

  const landed = meanRain(inputs, shade.windShare);
  const { accumulated } = routeRain(graph, landed.map((perArea, i) => perArea * areas[i]));
  const supply = average(accumulated.map((water, i) => (SHOWER_MM * water) / areas[i]), near);
  const light = average(skyVisibility, near);
  const upward = new Float32Array(count);
  for (let i = 0; i < count; i++) upward[i] = n[3 * i + 1];
  const facingUp = average(upward, wide);

  const hollow = new Float32Array(count);
  let foot = Infinity, area = 0;
  for (let i = 0; i < count; i++) {
    foot = Math.min(foot, p[3 * i + 1]);
    area += areas[i];
    let above = 0;
    for (let k = wide.offsets[i]; k < wide.offsets[i + 1]; k++) {
      const j = wide.indices[k];
      for (let a = 0; a < 3; a++) above += (p[3 * j + a] - p[3 * i + a]) * n[3 * i + a];
    }
    hollow[i] = ((above / (wide.offsets[i + 1] - wide.offsets[i])) * 1000) / scale;
  }

  const damp = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const holds = STONE_HOLDS_MM * (0.45 + 0.55 * clamp(facingUp[i], 0, 1))
      + (graph.pond[i] >= 0 ? POND_HOLDS_MM : 0) + HOLLOW_HOLDS_MM * clamp(hollow[i] / 2, 0, 1);
    const drying = shade.dryingPerDay * (1 - shade.skyShare + shade.skyShare * light[i]);
    const dryAfterRain = Math.exp((-1.6 * Math.min(holds, supply[i])) / drying / shade.daysBetweenShowers);
    const height = (p[3 * i + 1] - foot) / scale;
    const dryAboveGround = 1 - 0.65 * Math.exp(-height / RISING_DAMP_METRES);
    damp[i] = 1 - (1 - HUMID_AIR) * dryAfterRain * dryAboveGround;
  }

  return {
    count, mats: shade.mats, scale, areas, squareMetres: area / scale ** 2, near, wide, light, landed, supply, facingUp, hollow, damp,
    height: (i) => p[3 * i + 1],
    millimetres: (i, j) => (1000 * Math.hypot(p[3 * j] - p[3 * i], p[3 * j + 1] - p[3 * i + 1], p[3 * j + 2] - p[3 * i + 2])) / scale,
    noise(i, size, seed) {
      const s = 1 / (size * scale);
      return smoothNoise(p[3 * i] * s, p[3 * i + 1] * s, p[3 * i + 2] * s, seed);
    },
  };
}

/** Averages a value over each surfel's list, weighted by area. */
export function averageOver(values: ArrayLike<number>, areas: Float32Array, { offsets, indices }: SurfelLists): Float32Array {
  const out = new Float32Array(areas.length);
  for (let i = 0; i < out.length; i++) {
    let sum = 0, weight = 0;
    for (let k = offsets[i]; k < offsets[i + 1]; k++) {
      const j = indices[k];
      sum += areas[j] * values[j];
      weight += areas[j];
    }
    out[i] = sum / weight;
  }
  return out;
}

export const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));

/** 0 below `from`, 1 above `to`, and a smooth step in between. */
export function smoothstep(from: number, to: number, x: number): number {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}
