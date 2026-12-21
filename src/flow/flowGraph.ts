import { buildGrid } from '../surfels/spatialGrid.ts';
import { normalsAgree } from '../surfels/surfels.ts';
import { NO_LANDING } from './dripLanding.ts';

/**
 * The graph water follows over the surfels, built from the neighbour graph
 * and the drip landings. Gravity is -y.
 *
 * Depressions are filled before routing (priority-flood, Barnes et al. 2014),
 * so water that reaches a dip fills it to its rim and spills on, as in steady
 * rain, instead of stopping. Every edge leads to a surfel later in the sweep
 * order, so the graph has no cycles and one sweep routes a rain event.
 */

/**
 * How water leaving a surfel divides among its lower neighbours.
 *
 * - `downhill`: between the two lower neighbours either side of the
 *   surfel's downhill direction, the steepest descent in its tangent plane
 *   (from its normal), each in proportion to how close it lies to that
 *   direction in angle. This is D∞ (Tarboton 1997) with the surfel's
 *   neighbours in place of a grid's eight; Seibert and McGlynn (2007) adapt
 *   it to triangle facets. Water follows the surface's own slope, spreads
 *   only by the sampling's randomness, and never gathers into threads that
 *   the sampling places.
 * - `adaptive`: multiple-flow-direction routing by the slope to each
 *   neighbour, with an exponent that rises with the steepest downslope
 *   gradient (MFD-md, Qin et al. 2007). Water spreads as a sheet on gentle
 *   slopes and gathers into threads on steep ones; over randomly placed
 *   surfels the threads merge and leave dry stripes between them.
 * - `multiple`: the same with the exponent fixed at its gentlest value, so
 *   water always spreads.
 * - `single`: all of it to the steepest neighbour, so water always runs in
 *   threads.
 *
 * The slope to neighbour i is tan β_i, the drop over the horizontal
 * distance.
 */
export type RoutingMode = 'downhill' | 'adaptive' | 'multiple' | 'single';

export interface FlowOptions {
  readonly routing: RoutingMode;
  /**
   * A surfel drips when its normal points further below the horizontal than
   * this, in degrees from 0 (every downward-facing surfel drips) to 90 (none
   * do).
   */
  readonly dripThresholdDegrees: number;
}

/**
 * Halfway between a vertical face, where water runs down the surface, and a
 * ceiling, where it falls off at once.
 */
export const DEFAULT_DRIP_THRESHOLD_DEGREES = 45;

export const defaultFlowOptions: FlowOptions = {
  routing: 'downhill',
  dripThresholdDegrees: DEFAULT_DRIP_THRESHOLD_DEGREES,
};

/**
 * The flow-partition exponent of MFD-md (Qin et al. 2007): water goes to
 * lower neighbour i in proportion to (tan β_i)^p, where
 * p = 1.1 + 8.9 · min(e, 1) and e is the steepest downslope gradient, tan β.
 * 1.1 (Freeman 1991) spreads water across every downslope neighbour; 10 sends
 * nearly all of it down the steepest. The exponent reaches 10 at 45°.
 */
export const GENTLEST_PARTITION_EXPONENT = 1.1;
export const STEEPEST_PARTITION_EXPONENT = 10;
export const STEEP_GRADIENT = 1;

export function partitionExponent(steepestGradient: number): number {
  const steepness = Math.min(steepestGradient, STEEP_GRADIENT) / STEEP_GRADIENT;
  return GENTLEST_PARTITION_EXPONENT + (STEEPEST_PARTITION_EXPONENT - GENTLEST_PARTITION_EXPONENT) * steepness;
}

/**
 * Below this length of the downhill vector (the sine of the slope), a surfel
 * faces straight up and has no downhill direction of its own.
 */
const MIN_DOWNHILL_LENGTH = 1e-6;

/**
 * When every lower neighbour on a surfel's own side lies further than this
 * from its downhill direction, in degrees, the water has run into an edge
 * across its path, and it crosses the edge instead of running along it.
 */
export const EDGE_CROSSING_MIN_ANGLE_DEGREES = 60;
const EDGE_CROSSING_MIN_ANGLE = (EDGE_CROSSING_MIN_ANGLE_DEGREES * Math.PI) / 180;

/** Below this horizontal distance, as a fraction of the chord, a neighbour counts as straight below. */
const VERTICAL_CHORD = 1e-9;

/** What a surfel does with the water reaching it. */
export const SurfelFate = {
  /** Keeps it: the water evaporates there. */
  pool: 0,
  /** Passes it to lower neighbours along the surface. */
  flow: 1,
  /** Drips it onto its landing surfel. */
  drip: 2,
  /** Drips it off the mesh. */
  dripOffMesh: 3,
} as const;

export type SurfelFate = (typeof SurfelFate)[keyof typeof SurfelFate];

/** The per-mesh inputs to the flow graph, as loaded from a cache. */
export interface FlowSurfaceInputs {
  readonly count: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly neighbourOffsets: Uint32Array;
  readonly neighbourIndices: Uint32Array;
  readonly dripLanding: Int32Array;
  /**
   * Radius within which water can move from one surfel to the next, across
   * creases included. Without it, water follows only the cached same-side
   * neighbour graph and stops at sharp edges.
   */
  readonly neighbourRadius?: number;
}

/** Flow inputs with what never changes for a mesh: the flow neighbours. */
export interface FlowSurface extends FlowSurfaceInputs {
  /** The surfels water can move to from surfel i are `flowIndices[flowOffsets[i]]` to `flowIndices[flowOffsets[i + 1]]`. */
  readonly flowOffsets: Uint32Array;
  readonly flowIndices: Uint32Array;
  /**
   * 1 where a surfel has the opposite face of a thin part within the flow
   * radius: it lies near a knife edge, the rim of a thin shell or a fin.
   */
  readonly thinPart: Uint8Array;
}

/**
 * Two surfels count as opposite faces of a thin part, which water must not
 * pass through, when their normals are more than this many degrees apart and
 * each lies behind the other's surface. Water reaches the far face of a thin
 * part only round its edge.
 */
export const THIN_PART_MIN_NORMAL_ANGLE_DEGREES = 120;

/**
 * Water on a surfel has run into an edge across its path when nothing lower
 * on its own side lies within this many degrees of its downhill direction.
 */
export const FREE_EDGE_MIN_ANGLE_DEGREES = 60;

/**
 * Below this slope, in degrees, a surfel's downhill direction comes from its
 * normal's noise more than from the surface, so it is never taken to have
 * run into a free edge.
 */
export const FREE_EDGE_MIN_SLOPE_DEGREES = 5;

export interface FlowGraph {
  readonly fate: Uint8Array;
  /** Surfel i's outgoing edges are `targets[offsets[i]]` to `targets[offsets[i + 1]]`. */
  readonly offsets: Uint32Array;
  readonly targets: Uint32Array;
  /** Share of a surfel's water each edge carries; a surfel's shares sum to 1. */
  readonly fractions: Float64Array;
  /**
   * Height of the water surface at each surfel once every depression is full:
   * the surfel's own height, or the level at which its depression spills.
   * `fill[i] - y[i]` is how deep water stands there. Never rises along an edge.
   */
  readonly fill: Float64Array;
  /**
   * Which full pond each surfel lies in, numbered from 0, or -1 for a surfel
   * not under standing water. A pond is a connected run of flow neighbours
   * filled to the same level above their own heights.
   */
  readonly pond: Int32Array;
  /** Surfels in sweep order: every edge leads later in it. */
  readonly order: Uint32Array;
}

/** Finds each surfel's flow neighbours, which never change for a mesh. */
export function prepareFlowSurface(inputs: FlowSurfaceInputs): FlowSurface {
  const flow = inputs.neighbourRadius === undefined
    ? { offsets: inputs.neighbourOffsets, indices: inputs.neighbourIndices, thinPart: new Uint8Array(inputs.count) }
    : flowNeighbours(inputs, inputs.neighbourRadius);
  return { ...inputs, flowOffsets: flow.offsets, flowIndices: flow.indices, thinPart: flow.thinPart };
}

/**
 * Every surfel within `radius` that water can reach along the surface,
 * whatever its normal, so water crosses creases and wraps round convex
 * edges. The one exclusion is the opposite face of a thin part, which lies
 * within the radius but behind the surface; a surfel that has one is marked
 * in `thinPart`.
 */
function flowNeighbours(inputs: FlowSurfaceInputs, radius: number): { offsets: Uint32Array; indices: Uint32Array; thinPart: Uint8Array } {
  const { count, positions: p, normals: n } = inputs;
  const grid = buildGrid(radius, p, count);
  const radiusSquared = radius * radius;
  const oppositeDot = Math.cos((THIN_PART_MIN_NORMAL_ANGLE_DEGREES * Math.PI) / 180);
  const offsets = new Uint32Array(count + 1);
  const indices: number[] = [];
  const found: number[] = [];
  const thinPart = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    found.length = 0;
    grid.forEachNear(p[3 * i], p[3 * i + 1], p[3 * i + 2], (j) => {
      if (j === i) return;
      const cx = p[3 * j] - p[3 * i], cy = p[3 * j + 1] - p[3 * i + 1], cz = p[3 * j + 2] - p[3 * i + 2];
      const chordSquared = cx * cx + cy * cy + cz * cz;
      if (chordSquared >= radiusSquared) return;
      const normalDot = n[3 * i] * n[3 * j] + n[3 * i + 1] * n[3 * j + 1] + n[3 * i + 2] * n[3 * j + 2];
      if (normalDot < oppositeDot) {
        // Each behind the other's surface: the two faces of a thin part.
        const behindI = cx * n[3 * i] + cy * n[3 * i + 1] + cz * n[3 * i + 2] < 0;
        const behindJ = cx * n[3 * j] + cy * n[3 * j + 1] + cz * n[3 * j + 2] > 0;
        if (behindI && behindJ) {
          thinPart[i] = 1;
          return;
        }
      }
      found.push(j);
    });
    found.sort((a, b) => a - b);
    for (const j of found) indices.push(j);
    offsets[i + 1] = indices.length;
  }
  return { offsets, indices: new Uint32Array(indices), thinPart };
}

/**
 * Builds the flow graph for a choice of routing mode and drip threshold.
 *
 * First, which surfels drip:
 * - Facing down beyond the drip threshold: drips to its landing surfel, or
 *   off the mesh.
 * - A low point, with no strictly lower neighbour on either side of the
 *   surface, that faces sideways or down: nothing holds the water, so it
 *   drips from there, as water clinging round an edge falls from the edge's
 *   lowest point.
 * - A dead end facing up: a low point that the depression filling below
 *   can't reach, because its face ends at an edge too sharp for water to
 *   wrap round. Water reaching the edge falls from it, onto whatever is
 *   below or off the mesh.
 * - A free edge across the water's path: a surfel beside the opposite face
 *   of a thin part, sloping at least `FREE_EDGE_MIN_SLOPE_DEGREES`, with
 *   nothing lower across the edge and nothing lower on its own side within
 *   `FREE_EDGE_MIN_ANGLE_DEGREES` of downhill. Its water has reached the lip
 *   of a knife edge, a fin or a thin shell, and falls from where it arrives.
 *   Otherwise the lower surfels along the lip, lower only by sampling
 *   chance, would carry it sideways along the edge to wherever the edge
 *   ends.
 *
 * Water leaves the mesh only where it drips off, so every depression is
 * filled up to the level at which it would spill on towards there
 * (priority-flood, Barnes et al. 2014): `fill`. Then every other surfel passes its water on:
 * - To its neighbours with a strictly lower water surface. Only those can
 *   take water, which keeps the graph free of cycles. In `downhill` routing
 *   the surfel's downhill direction comes from its normal, and the water
 *   goes to the two of those neighbours either side of it, in proportion to
 *   how close each lies to it in angle (D∞, Tarboton 1997). The other modes
 *   split by the slope to each neighbour, tan β_i: the drop in `fill` over
 *   the horizontal distance, from positions as in terrain models. In
 *   `adaptive` routing the shares are (tan β_i)^p, with p rising from 1.1 on
 *   gentle slopes to 10 at 45° and steeper (MFD-md, Qin et al. 2007). Qin's
 *   contour-length factor is left out: it comes from the eight directions of
 *   a grid, and surfel neighbourhoods have no fixed directions. A surfel
 *   facing straight up has no downhill direction, so `downhill` routing
 *   splits its water as `adaptive` does.
 * - Neighbours on the surfel's own side of the surface come first. A surfel
 *   looks across creases, to lower flow neighbours on other sides, only
 *   when it has no lower neighbour on its own side, or when every one of
 *   them lies more than `EDGE_CROSSING_MIN_ANGLE_DEGREES` from its downhill
 *   direction: the water has run into an edge across its path, and the
 *   only lower ground left on its own face is along the edge. Across a
 *   crease the water is split by slope as in `adaptive` (in `downhill`
 *   routing too: the normal says nothing about which way round an edge is
 *   down). Water then wraps round a sharp convex edge, or runs from a wall
 *   onto the floor, where it meets the edge, instead of stopping or running
 *   sideways along the edge to a few low spots. It never leaks over an edge
 *   alongside its flow: there a lower neighbour lies straight ahead.
 * - Where the water surface is level, inside a filled depression or on a
 *   level face, there is no slope to follow, and the water moves as a thin
 *   film: down the film's potential (`levelPotential`) to level neighbours
 *   and to where the level region drains away, in proportion to the drop.
 *   That spreads as a sheet towards every way out, instead of single paths
 *   that merge into tendrils and leave dry divides where the nearest way out
 *   changes. Inside a full pond the routing is only bookkeeping: routing
 *   reports the pond's throughflow at every surfel of it (`pond`).
 * - Every part of the mesh then drains to an outlet, so nothing pools; the
 *   pool fate remains only as a guard.
 *
 * The water surface never rises along an edge, and the sweep order is a
 * topological order of the edges, so one sweep routes a rain event.
 */
export function buildFlowGraph(surface: FlowSurface, options: FlowOptions = defaultFlowOptions): FlowGraph {
  const { count, positions: p, normals: n, neighbourOffsets, neighbourIndices, flowOffsets, flowIndices, dripLanding } = surface;
  const minDripDepth = Math.sin((options.dripThresholdDegrees * Math.PI) / 180);
  const routing = options.routing;
  const y = (i: number) => p[3 * i + 1];

  // 1. Drips.
  const drips = new Uint8Array(count);
  const atFreeEdge = new Uint8Array(count);
  for (let i = 0; i < count; i++) if (surface.thinPart[i] && endsAtFreeEdge(i, surface)) atFreeEdge[i] = 1;
  for (let i = 0; i < count; i++) {
    const ny = n[3 * i + 1];
    if (-ny > minDripDepth) drips[i] = 1;
    else if (ny <= 0 && !hasLowerNeighbour(i, neighbourOffsets, neighbourIndices, p) && !hasLowerNeighbour(i, flowOffsets, flowIndices, p)) drips[i] = 1;
    else if (atFreeEdge[i] && lowerNeighboursAll(i, neighbourOffsets, neighbourIndices, p, atFreeEdge)) drips[i] = 1;
    if (drips[i] && dripLanding[i] !== NO_LANDING && !(y(dripLanding[i]) < y(i))) {
      throw new Error(`Surfel ${i} drips onto surfel ${dripLanding[i]}, which is not below it; rerun the precompute.`);
    }
  }

  // 2. Fill depressions. Water leaves the mesh only where it drips off, so
  // flood from those surfels back up the way water comes to them, lowest
  // water surface first: through flow neighbours, and from a landing surfel
  // to the surfels dripping onto it. Equal levels go first come, first
  // served. A dripping surfel is reached only from its landing: its water
  // falls rather than spreads. If the landing lies in a depression filled
  // above the dripping surfel, the depression's overflow would come straight
  // back, so the surfel is flooded with it.
  //
  // A part the flood never reaches has no way out: its water runs to dead
  // ends, low points with no lower flow neighbour on any side, such as the
  // rim of a cone whose base meets its side too sharply to wrap round.
  // Nothing holds water there, so each dead end drips, like any edge water
  // reaches, and the drop lands on whatever is below or leaves the mesh. The
  // flood then runs again with those drips as outlets, until it reaches
  // everything.
  const fill = new Float64Array(count);
  const parent = new Int32Array(count);
  const flooded = new Uint8Array(count);
  const heap = new FloodQueue();
  for (;;) {
    // Surfels dripping onto surfel i: dripSources[dripStart[i]] to dripSources[dripStart[i + 1]].
    const dripStart = new Uint32Array(count + 1);
    for (let i = 0; i < count; i++) if (drips[i] && dripLanding[i] !== NO_LANDING) dripStart[dripLanding[i] + 1]++;
    for (let i = 0; i < count; i++) dripStart[i + 1] += dripStart[i];
    const dripSources = new Uint32Array(dripStart[count]);
    const filled = dripStart.slice(0, count);
    for (let i = 0; i < count; i++) if (drips[i] && dripLanding[i] !== NO_LANDING) dripSources[filled[dripLanding[i]]++] = i;
    fill.fill(Infinity);
    parent.fill(-1);
    flooded.fill(0);
    for (let i = 0; i < count; i++) if (drips[i] && dripLanding[i] === NO_LANDING) { fill[i] = y(i); heap.push(i, fill[i]); }
    const reach = (j: number, from: number) => {
      const level = Math.max(y(j), fill[from]);
      if (level < fill[j]) {
        fill[j] = level;
        parent[j] = from;
        heap.push(j, level);
      }
    };
    while (heap.size > 0) {
      const i = heap.pop();
      if (flooded[i]) continue;
      flooded[i] = 1;
      for (let k = flowOffsets[i]; k < flowOffsets[i + 1]; k++) {
        const j = flowIndices[k];
        if (!flooded[j] && !drips[j]) reach(j, i);
      }
      for (let k = dripStart[i]; k < dripStart[i + 1]; k++) {
        const j = dripSources[k];
        if (!flooded[j]) reach(j, i);
      }
    }
    let deadEnds = 0;
    for (let i = 0; i < count; i++) {
      if (flooded[i] || drips[i] || hasLowerNeighbour(i, flowOffsets, flowIndices, p)) continue;
      if (dripLanding[i] !== NO_LANDING && !(y(dripLanding[i]) < y(i))) {
        throw new Error(`Surfel ${i} drips onto surfel ${dripLanding[i]}, which is not below it; rerun the precompute.`);
      }
      drips[i] = 1;
      deadEnds++;
    }
    if (deadEnds === 0) break;
  }
  for (let i = 0; i < count; i++) if (!flooded[i]) fill[i] = y(i);

  // 3. Level ground: flooded surfels with no flow neighbour whose water
  // surface is lower. Water there spreads as a film whose thickness h obeys
  // div(h³ grad h) = -rain (lubrication theory), so φ = h⁴/4 solves a
  // Poisson equation, zero where the level region drains away. Solved on the
  // graph, with one unit of rain per surfel, the flow i → j is the potential
  // drop φ_i - φ_j, and it carries every surfel's rain exactly. A surfel
  // drains the level if it isn't level itself and its water leaves the
  // level: a dripping surfel whose drop lands back at the same water surface
  // doesn't.
  const drainsLevel = (j: number) => !drips[j] || dripLanding[j] === NO_LANDING || fill[dripLanding[j]] < fill[j];
  const potential = levelPotential(count, flowOffsets, flowIndices, fill, drips, flooded, drainsLevel);

  // 4. Edges.
  const fate = new Uint8Array(count);
  const offsets = new Uint32Array(count + 1);
  const targets: number[] = [];
  const fractions: number[] = [];
  const candidates: number[] = [];
  const weights: number[] = [];

  /**
   * Passes the water on: all to the steepest candidate, or split by
   * (tan β_i)^p. On level ground the weights are already the film's flow.
   */
  const emit = (level: boolean, asWeighted = false) => {
    if (asWeighted) {
      let total = 0;
      for (const w of weights) total += w;
      for (let k = 0; k < weights.length; k++) {
        if (weights[k] > 0) {
          targets.push(candidates[k]);
          fractions.push(weights[k] / total);
        }
      }
      return;
    }
    let steepest = 0;
    for (let k = 1; k < weights.length; k++) if (weights[k] > weights[steepest]) steepest = k;
    if (routing === 'single') {
      targets.push(candidates[steepest]);
      fractions.push(1);
      return;
    }
    const gradient = weights[steepest];
    const exponent = level ? 1 : routing === 'multiple' ? GENTLEST_PARTITION_EXPONENT : partitionExponent(gradient);
    // Relative to the steepest, so very steep walls can't overflow.
    let total = 0;
    for (let k = 0; k < weights.length; k++) {
      weights[k] = (weights[k] / gradient) ** exponent;
      total += weights[k];
    }
    for (let k = 0; k < weights.length; k++) {
      if (weights[k] > 0) {
        targets.push(candidates[k]);
        fractions.push(weights[k] / total);
      }
    }
  };

  /**
   * Fills `candidates` with surfel i's neighbours from one adjacency list
   * whose water surface is strictly lower, and `weights` with the slope to
   * each, tan β. With `acrossCreases`, only neighbours on another side of the
   * surface count.
   */
  const gatherCandidates = (i: number, adjacencyOffsets: Uint32Array, adjacency: Uint32Array, acrossCreases: boolean) => {
    candidates.length = 0;
    weights.length = 0;
    for (let k = adjacencyOffsets[i]; k < adjacencyOffsets[i + 1]; k++) {
      const j = adjacency[k];
      const drop = fill[i] - fill[j];
      if (!(drop > 0)) continue;
      if (acrossCreases && normalsAgree(n, i, n, j)) continue;
      const dx = p[3 * j] - p[3 * i], dz = p[3 * j + 2] - p[3 * i + 2];
      const horizontal = Math.max(Math.hypot(dx, dz), VERTICAL_CHORD * drop);
      candidates.push(j);
      weights.push(drop / horizontal);
    }
  };

  /**
   * Keeps from `candidates` only the two either side of surfel i's downhill
   * direction, weighted by closeness in angle, so `emit` passes the weights
   * on as they are. Returns false where the surfel faces straight up and has
   * no downhill direction; the slope weights then stand.
   */
  /**
   * The smallest angle, in the tangent plane, between surfel i's downhill
   * direction and the way to any of `candidates`; 0 where the surfel faces
   * straight up and has no downhill direction.
   */
  const nearestToDownhill = (i: number): number => {
    const nx = n[3 * i], ny = n[3 * i + 1], nz = n[3 * i + 2];
    let gx = nx * ny, gy = ny * ny - 1, gz = nz * ny;
    const length = Math.hypot(gx, gy, gz);
    if (length < MIN_DOWNHILL_LENGTH) return 0;
    gx /= length; gy /= length; gz /= length;
    const ax = ny * gz - nz * gy, ay = nz * gx - nx * gz, az = nx * gy - ny * gx;
    let nearest = Infinity;
    for (const j of candidates) {
      const cx = p[3 * j] - p[3 * i], cy = p[3 * j + 1] - p[3 * i + 1], cz = p[3 * j + 2] - p[3 * i + 2];
      nearest = Math.min(nearest, Math.abs(Math.atan2(cx * ax + cy * ay + cz * az, cx * gx + cy * gy + cz * gz)));
    }
    return nearest;
  };

  const bracketDownhill = (i: number): boolean => {
    const nx = n[3 * i], ny = n[3 * i + 1], nz = n[3 * i + 2];
    // Downhill: -y with its component along the normal removed.
    let gx = nx * ny, gy = ny * ny - 1, gz = nz * ny;
    const length = Math.hypot(gx, gy, gz);
    if (length < MIN_DOWNHILL_LENGTH) return false;
    gx /= length; gy /= length; gz /= length;
    // Across the slope, in the tangent plane.
    const ax = ny * gz - nz * gy, ay = nz * gx - nx * gz, az = nx * gy - ny * gx;
    let left = -1, right = -1, leftAngle = Infinity, rightAngle = Infinity;
    for (let k = 0; k < candidates.length; k++) {
      const j = candidates[k];
      const cx = p[3 * j] - p[3 * i], cy = p[3 * j + 1] - p[3 * i + 1], cz = p[3 * j + 2] - p[3 * i + 2];
      const angle = Math.atan2(cx * ax + cy * ay + cz * az, cx * gx + cy * gy + cz * gz);
      if (angle >= 0 && angle < leftAngle) { left = k; leftAngle = angle; }
      if (angle < 0 && -angle < rightAngle) { right = k; rightAngle = -angle; }
    }
    for (let k = 0; k < weights.length; k++) weights[k] = 0;
    if (left >= 0 && right >= 0 && leftAngle + rightAngle < Math.PI) {
      weights[left] = rightAngle / (leftAngle + rightAngle);
      weights[right] = leftAngle / (leftAngle + rightAngle);
    } else {
      // Every lower neighbour lies to one side, or the two enclose more than
      // a half-turn: all to the one nearest the downhill direction.
      weights[left >= 0 && (right < 0 || leftAngle <= rightAngle) ? left : right] = 1;
    }
    return true;
  };

  for (let i = 0; i < count; i++) {
    if (drips[i]) {
      const landing = dripLanding[i];
      if (landing === NO_LANDING) {
        fate[i] = SurfelFate.dripOffMesh;
      } else {
        fate[i] = SurfelFate.drip;
        targets.push(landing);
        fractions.push(1);
      }
    } else {
      const level = potential[i] > 0;
      let bracketed = false;
      if (potential[i] < 0) {
        // Level ground that drains only through a drip back into its own
        // water: one step along the path by which the flood reached it.
        candidates.length = 0;
        weights.length = 0;
        candidates.push(parent[i]);
        weights.push(1);
      } else if (level) {
        // Down the film's potential, to level neighbours and to where the
        // level region drains away (potential 0).
        candidates.length = 0;
        weights.length = 0;
        for (let k = flowOffsets[i]; k < flowOffsets[i + 1]; k++) {
          const j = flowIndices[k];
          if (fill[j] === fill[i] && potential[j] >= 0 && potential[j] < potential[i] && (potential[j] > 0 || drainsLevel(j))) {
            candidates.push(j);
            weights.push(potential[i] - potential[j]);
          }
        }
      } else {
        gatherCandidates(i, neighbourOffsets, neighbourIndices, false);
        let crossed = false;
        if (candidates.length > 0 && nearestToDownhill(i) > EDGE_CROSSING_MIN_ANGLE) {
          // Lower ground on this side lies only along an edge across the
          // water's path: cross the edge if anything beyond it is lower.
          const ownCandidates = candidates.slice(), ownWeights = weights.slice();
          gatherCandidates(i, flowOffsets, flowIndices, true);
          crossed = candidates.length > 0;
          if (!crossed) { candidates.push(...ownCandidates); weights.push(...ownWeights); }
        }
        if (crossed) {
          // Split by slope, as below.
        } else if (candidates.length > 0) bracketed = routing === 'downhill' && bracketDownhill(i);
        else gatherCandidates(i, flowOffsets, flowIndices, true);
      }
      if (candidates.length > 0) {
        fate[i] = SurfelFate.flow;
        emit(level, bracketed);
      } else {
        fate[i] = SurfelFate.pool;
      }
    }
    offsets[i + 1] = targets.length;
  }

  // 5. Ponds: connected surfels under standing water at one level.
  const pond = new Int32Array(count).fill(-1);
  const stack: number[] = [];
  let ponds = 0;
  for (let seed = 0; seed < count; seed++) {
    if (pond[seed] >= 0 || !(fill[seed] > y(seed))) continue;
    pond[seed] = ponds;
    stack.push(seed);
    while (stack.length > 0) {
      const i = stack.pop()!;
      for (let k = flowOffsets[i]; k < flowOffsets[i + 1]; k++) {
        const j = flowIndices[k];
        if (pond[j] < 0 && fill[j] === fill[i] && fill[j] > y(j)) {
          pond[j] = ponds;
          stack.push(j);
        }
      }
    }
    ponds++;
  }

  const targetArray = new Uint32Array(targets);
  return {
    fate,
    offsets,
    targets: targetArray,
    fractions: new Float64Array(fractions),
    fill,
    pond,
    order: sweepOrder(count, offsets, targetArray),
  };
}

/**
 * The film potential on level ground: for every flooded surfel with no flow
 * neighbour at a lower water surface, φ_i solves
 * Σ_j (φ_i - φ_j) = 1 over its flow neighbours j at the same water surface,
 * with φ = 0 on those that drain the level. Level surfels not connected to
 * any such neighbour get -1; everything else 0. The system is positive
 * definite: conjugate gradients with a Jacobi preconditioner.
 */
function levelPotential(
  count: number, offsets: Uint32Array, indices: Uint32Array, fill: Float64Array, drips: Uint8Array, flooded: Uint8Array,
  drainsLevel: (j: number) => boolean,
): Float64Array {
  const potential = new Float64Array(count);
  const isLevel = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (drips[i] || !flooded[i]) continue;
    let lower = false;
    for (let k = offsets[i]; k < offsets[i + 1] && !lower; k++) lower = fill[indices[k]] < fill[i];
    if (!lower) isLevel[i] = 1;
  }
  const isOutlet = (j: number) => !isLevel[j] && drainsLevel(j);
  // Keep only level surfels connected to an outlet at their level.
  const unknowns: number[] = [];
  const isUnknown = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (!isLevel[i] || isUnknown[i]) continue;
    let touches = false;
    for (let k = offsets[i]; k < offsets[i + 1] && !touches; k++) touches = fill[indices[k]] === fill[i] && isOutlet(indices[k]);
    if (!touches) continue;
    isUnknown[i] = 1;
    const stack = [i];
    while (stack.length > 0) {
      const a = stack.pop()!;
      unknowns.push(a);
      for (let k = offsets[a]; k < offsets[a + 1]; k++) {
        const b = indices[k];
        if (isLevel[b] && !isUnknown[b] && fill[b] === fill[a]) { isUnknown[b] = 1; stack.push(b); }
      }
    }
  }
  for (let i = 0; i < count; i++) if (isLevel[i] && !isUnknown[i]) potential[i] = -1;
  const m = unknowns.length;
  if (m === 0) return potential;
  // The system over the unknowns alone, in compressed sparse row form.
  const local = new Int32Array(count).fill(-1);
  for (let a = 0; a < m; a++) local[unknowns[a]] = a;
  const diagonal = new Float64Array(m);
  const rowStart = new Uint32Array(m + 1);
  const columns: number[] = [];
  for (let a = 0; a < m; a++) {
    const i = unknowns[a];
    for (let k = offsets[i]; k < offsets[i + 1]; k++) {
      const j = indices[k];
      if (fill[j] !== fill[i]) continue;
      if (isUnknown[j]) { diagonal[a]++; columns.push(local[j]); }
      else if (isOutlet(j)) diagonal[a]++;
    }
    rowStart[a + 1] = columns.length;
  }
  const column = new Uint32Array(columns);
  const x = new Float64Array(m), r = new Float64Array(m).fill(1), z = new Float64Array(m), d = new Float64Array(m), q = new Float64Array(m);
  let rz = 0;
  for (let a = 0; a < m; a++) { z[a] = 1 / diagonal[a]; d[a] = z[a]; rz += z[a]; }
  const tolerance = 1e-24 * m;
  for (let iteration = 0; iteration < 10 * m && rz > tolerance; iteration++) {
    let dq = 0;
    for (let a = 0; a < m; a++) {
      let sum = diagonal[a] * d[a];
      for (let k = rowStart[a]; k < rowStart[a + 1]; k++) sum -= d[column[k]];
      q[a] = sum;
      dq += d[a] * sum;
    }
    const alpha = rz / dq;
    let rzNext = 0;
    for (let a = 0; a < m; a++) {
      x[a] += alpha * d[a];
      r[a] -= alpha * q[a];
      z[a] = r[a] / diagonal[a];
      rzNext += r[a] * z[a];
    }
    const beta = rzNext / rz;
    rz = rzNext;
    for (let a = 0; a < m; a++) d[a] = z[a] + beta * d[a];
  }
  for (let a = 0; a < m; a++) potential[unknowns[a]] = x[a];
  return potential;
}

const FREE_EDGE_MIN_ANGLE = (FREE_EDGE_MIN_ANGLE_DEGREES * Math.PI) / 180;
const FREE_EDGE_MIN_SINE = Math.sin((FREE_EDGE_MIN_SLOPE_DEGREES * Math.PI) / 180);

/**
 * Whether water on surfel i has run into an edge across its path that it
 * can't cross: the surfel slopes at least `FREE_EDGE_MIN_SLOPE_DEGREES`,
 * every strictly lower neighbour on its own side, if any, lies more than
 * `FREE_EDGE_MIN_ANGLE_DEGREES` from its downhill direction, and no flow
 * neighbour on another side is lower.
 */
function endsAtFreeEdge(i: number, surface: FlowSurface): boolean {
  const { positions: p, normals: n, neighbourOffsets, neighbourIndices, flowOffsets, flowIndices } = surface;
  const nx = n[3 * i], ny = n[3 * i + 1], nz = n[3 * i + 2];
  // Downhill: -y with its component along the normal removed; its length is
  // the sine of the slope.
  let gx = nx * ny, gy = ny * ny - 1, gz = nz * ny;
  const length = Math.hypot(gx, gy, gz);
  if (length < FREE_EDGE_MIN_SINE) return false;
  gx /= length; gy /= length; gz /= length;
  // Across the slope, in the tangent plane.
  const ax = ny * gz - nz * gy, ay = nz * gx - nx * gz, az = nx * gy - ny * gx;
  const y = p[3 * i + 1];
  for (let k = neighbourOffsets[i]; k < neighbourOffsets[i + 1]; k++) {
    const j = neighbourIndices[k];
    if (!(p[3 * j + 1] < y)) continue;
    const cx = p[3 * j] - p[3 * i], cy = p[3 * j + 1] - y, cz = p[3 * j + 2] - p[3 * i + 2];
    if (Math.abs(Math.atan2(cx * ax + cy * ay + cz * az, cx * gx + cy * gy + cz * gz)) <= FREE_EDGE_MIN_ANGLE) return false;
  }
  for (let k = flowOffsets[i]; k < flowOffsets[i + 1]; k++) {
    const j = flowIndices[k];
    if (p[3 * j + 1] < y && !normalsAgree(n, i, n, j)) return false;
  }
  return true;
}

/** Whether every strictly lower neighbour of surfel i in one adjacency list is marked. */
function lowerNeighboursAll(i: number, adjacencyOffsets: Uint32Array, adjacency: Uint32Array, p: Float32Array, marked: Uint8Array): boolean {
  for (let k = adjacencyOffsets[i]; k < adjacencyOffsets[i + 1]; k++) {
    const j = adjacency[k];
    if (p[3 * j + 1] < p[3 * i + 1] && !marked[j]) return false;
  }
  return true;
}

/** Whether surfel i has a strictly lower neighbour in one adjacency list. */
function hasLowerNeighbour(i: number, adjacencyOffsets: Uint32Array, adjacency: Uint32Array, p: Float32Array): boolean {
  for (let k = adjacencyOffsets[i]; k < adjacencyOffsets[i + 1]; k++) {
    if (p[3 * adjacency[k] + 1] < p[3 * i + 1]) return true;
  }
  return false;
}

/**
 * A topological order of the edges (Kahn's algorithm): every surfel comes
 * after all the surfels passing water to it. Every edge leads to a lower
 * water surface, or at the same one down the film's potential or along the
 * flood's path, so there is no cycle; a failure here is a bug.
 */
function sweepOrder(count: number, offsets: Uint32Array, targets: Uint32Array): Uint32Array {
  const inflow = new Uint32Array(count);
  for (let k = 0; k < targets.length; k++) inflow[targets[k]]++;
  const order = new Uint32Array(count);
  let head = 0, tail = 0;
  for (let i = 0; i < count; i++) if (inflow[i] === 0) order[tail++] = i;
  while (head < tail) {
    const i = order[head++];
    for (let k = offsets[i]; k < offsets[i + 1]; k++) {
      if (--inflow[targets[k]] === 0) order[tail++] = targets[k];
    }
  }
  if (tail < count) throw new Error(`The flow graph has a cycle through ${count - tail} surfels.`);
  return order;
}

/**
 * A binary min-heap of surfels keyed by water level; equal levels come out
 * in the order they went in. A surfel can be in it more than once.
 */
class FloodQueue {
  private surfels = new Uint32Array(1024);
  private levels = new Float64Array(1024);
  private stamps = new Float64Array(1024);
  size = 0;

  private next = 0;

  push(surfel: number, level: number): void {
    if (this.size === this.surfels.length) this.grow();
    let c = this.size++;
    const stamp = this.next++;
    while (c > 0) {
      const up = (c - 1) >> 1;
      if (this.levels[up] < level || (this.levels[up] === level && this.stamps[up] < stamp)) break;
      this.surfels[c] = this.surfels[up]; this.levels[c] = this.levels[up]; this.stamps[c] = this.stamps[up];
      c = up;
    }
    this.surfels[c] = surfel; this.levels[c] = level; this.stamps[c] = stamp;
  }

  pop(): number {
    const top = this.surfels[0];
    const n = --this.size;
    const surfel = this.surfels[n], level = this.levels[n], stamp = this.stamps[n];
    let c = 0;
    for (;;) {
      let child = 2 * c + 1;
      if (child >= n) break;
      if (child + 1 < n && (this.levels[child + 1] < this.levels[child]
        || (this.levels[child + 1] === this.levels[child] && this.stamps[child + 1] < this.stamps[child]))) child++;
      if (level < this.levels[child] || (level === this.levels[child] && stamp < this.stamps[child])) break;
      this.surfels[c] = this.surfels[child]; this.levels[c] = this.levels[child]; this.stamps[c] = this.stamps[child];
      c = child;
    }
    this.surfels[c] = surfel; this.levels[c] = level; this.stamps[c] = stamp;
    return top;
  }

  private grow(): void {
    const size = 2 * this.surfels.length;
    const surfels = new Uint32Array(size); surfels.set(this.surfels); this.surfels = surfels;
    const levels = new Float64Array(size); levels.set(this.levels); this.levels = levels;
    const stamps = new Float64Array(size); stamps.set(this.stamps); this.stamps = stamps;
  }
}
