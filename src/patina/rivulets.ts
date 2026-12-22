import { SurfelFate, type FlowGraph } from '../flow/flowGraph.ts';
import { surfelsWithin, type SurfelLists } from '../surfels/surfelsWithin.ts';

/**
 * Turns the flow graph's averaged sheet of water into separate rivulets.
 *
 * The flow graph splits each surfel's water between its downhill neighbours,
 * which gives the average over many possible paths. Rain on a statue is far
 * too little to hold a continuous film (Hartley & Murgatroyd 1964), so it
 * runs in rivulets with dry metal between them. Colour saturates with water,
 * so colouring the average is not the same as averaging the colour: the
 * average paints every runoff area evenly.
 *
 * Here each surfel sends all its water to one of its downhill neighbours.
 * Paths that meet stay together, as in Scheidegger's (1967) random river
 * networks, so tracks merge on the way down.
 *
 * Picking a neighbour at random would make the paths wander by about a
 * surfel per step, so the number of tracks would follow the surfel spacing.
 * Instead every path carries how far it has strayed sideways from the
 * direction it should have followed, and picks the neighbour that corrects
 * this best: the least transversal deviation of Orlandini et al. (2003). The
 * wandering then comes only from a smooth noise field that turns the
 * downhill direction, with a size and strength in physical units. It stands
 * in for the small bumps and dirt that deflect a rivulet.
 *
 * Two rivulets closer than a rivulet's width touch, so they become one: a
 * path steers towards any larger one that passed within that distance.
 * Without this, a finer sampling would keep more tracks side by side.
 *
 * The bumps change slowly as dirt and corrosion build up, so tracks computed
 * for a later time drift away from the earlier ones instead of jumping.
 */
export interface RivuletOptions {
  /** Paths closer than this join, in model units. At least the surfel spacing. */
  readonly width: number;
  /** Size of the bumps that deflect a rivulet, in model units. */
  readonly wanderLength: number;
  /** Largest angle a bump turns a rivulet away from downhill. */
  readonly wanderDegrees: number;
  readonly seed: number;
}

/** How steeply a path turns towards a larger one it touches: tan of 45°. */
const JOINING_TURN = 1;

/**
 * Prepares `graph` for gathering and returns a function giving the graph with
 * every surfel's shares replaced by a single 1. `rain` weighs the strays of
 * paths that meet. `time` moves the bumps on: they are entirely different
 * once it has grown by 1. The same rain and time always give the same tracks.
 */
export function prepareRivulets(
  graph: FlowGraph, positions: Float32Array, normals: Float32Array, options: RivuletOptions,
): (rain: ArrayLike<number>, time?: number) => FlowGraph {
  // Finding the paths within reach takes most of the time, so it is done once.
  const touching = surfelsWithin(positions, normals, graph.fate.length, options.width);
  return (rain, time = 0) => gather(graph, positions, normals, touching, rain, time, options);
}

function gather(
  graph: FlowGraph, positions: Float32Array, normals: Float32Array, touching: SurfelLists,
  rain: ArrayLike<number>, time: number, options: RivuletOptions,
): FlowGraph {
  const { fate, offsets, targets, fractions, order } = graph;
  const count = fate.length;
  const single = new Float64Array(fractions.length);
  const water = Float64Array.from(rain);
  // Water-weighted sum of the strays arriving at each surfel, as vectors.
  const stray = new Float64Array(3 * count);
  const done = new Uint8Array(count);
  const maxTurn = (options.wanderDegrees * Math.PI) / 180;

  for (let r = 0; r < count; r++) {
    const i = order[r];
    const a = offsets[i], b = offsets[i + 1];
    done[i] = 1;
    if (b === a) continue;
    let pick = a;
    if (fate[i] === SurfelFate.flow && b - a > 1) {
      const px = positions[3 * i], py = positions[3 * i + 1], pz = positions[3 * i + 2];
      let dx = 0, dy = 0, dz = 0;
      for (let k = a; k < b; k++) {
        const j = targets[k];
        const ex = positions[3 * j] - px, ey = positions[3 * j + 1] - py, ez = positions[3 * j + 2] - pz;
        const s = fractions[k] / Math.max(Math.hypot(ex, ey, ez), 1e-12);
        dx += s * ex; dy += s * ey; dz += s * ez;
      }
      const dl = Math.max(Math.hypot(dx, dy, dz), 1e-12);
      dx /= dl; dy /= dl; dz /= dl;
      const nx = normals[3 * i], ny = normals[3 * i + 1], nz = normals[3 * i + 2];
      let sx = ny * dz - nz * dy, sy = nz * dx - nx * dz, sz = nx * dy - ny * dx;
      const sl = Math.max(Math.hypot(sx, sy, sz), 1e-12);
      sx /= sl; sy /= sl; sz /= sl;

      const w = water[i];
      const carried = w > 0 ? (stray[3 * i] * sx + stray[3 * i + 1] * sy + stray[3 * i + 2] * sz) / w : 0;
      let turn = Math.tan(maxTurn * driftingNoise(px / options.wanderLength, py / options.wanderLength, pz / options.wanderLength, time, options.seed));
      // The largest path already routed within reach, if it carries more than this one.
      let larger = -1, most = w;
      for (let k = touching.offsets[i]; k < touching.offsets[i + 1]; k++) {
        const j = touching.indices[k];
        if (!done[j] || water[j] <= most) continue;
        larger = j;
        most = water[j];
      }
      if (larger >= 0) {
        const side = (positions[3 * larger] - px) * sx + (positions[3 * larger + 1] - py) * sy + (positions[3 * larger + 2] - pz) * sz;
        turn = Math.sign(side) * JOINING_TURN;
      }
      let best = Infinity, bestStray = 0;
      for (let k = a; k < b; k++) {
        if (fractions[k] <= 0) continue;
        const j = targets[k];
        const ex = positions[3 * j] - px, ey = positions[3 * j + 1] - py, ez = positions[3 * j + 2] - pz;
        const off = carried + (ex * sx + ey * sy + ez * sz) - turn * (ex * dx + ey * dy + ez * dz);
        if (Math.abs(off) < best) {
          // Where the neighbours cannot follow the wanted direction the stray
          // would grow without end, so it is capped at the step just taken.
          const step = Math.hypot(ex, ey, ez);
          best = Math.abs(off);
          bestStray = Math.max(-step, Math.min(step, off));
          pick = k;
        }
      }
      const j = targets[pick];
      stray[3 * j] += w * bestStray * sx;
      stray[3 * j + 1] += w * bestStray * sy;
      stray[3 * j + 2] += w * bestStray * sz;
    }
    single[pick] = 1;
    water[targets[pick]] += water[i];
  }
  return { ...graph, fractions: single };
}

/**
 * Smooth noise that changes with `time`: an unrelated field at every whole
 * number, with a blend in between that keeps its strength.
 */
function driftingNoise(x: number, y: number, z: number, time: number, seed: number): number {
  const field = Math.floor(time), angle = ((time - field) * Math.PI) / 2;
  const from = smoothNoise(x, y, z, seed + 7 * field);
  if (angle === 0) return from;
  const blended = Math.cos(angle) * from + Math.sin(angle) * smoothNoise(x, y, z, seed + 7 * (field + 1));
  return Math.max(-1, Math.min(1, blended));
}

/** Random values at whole-number points, blended smoothly between them; -1 to 1. */
export function smoothNoise(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz);
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const cx = c & 1, cy = (c >> 1) & 1, cz = c >> 2;
    sum += (cx ? fx : 1 - fx) * (cy ? fy : 1 - fy) * (cz ? fz : 1 - fz) * hash(ix + cx, iy + cy, iz + cz, seed);
  }
  return 2 * sum - 1;
}

const fade = (t: number) => t * t * (3 - 2 * t);

function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed, 1103515245);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
