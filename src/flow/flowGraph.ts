import { buildGrid } from '../surfels/spatialGrid.ts';
import { normalsAgree } from '../surfels/surfels.ts';
import { NO_LANDING } from './dripLanding.ts';

/**
 * The graph water follows over the surfels, built from the neighbour graph
 * and the drip landings. Gravity is -y.
 *
 * Every edge leads to a surfel later in the sweep order (highest first), so
 * the graph has no cycles and one sweep routes a rain event.
 */

/**
 * How water leaving a surfel divides among its lower neighbours, by the
 * slope to each: tan β_i, the drop over the horizontal distance.
 *
 * - `adaptive`: multiple-flow-direction routing with an exponent that rises
 *   with the steepest downslope gradient (MFD-md, Qin et al. 2007). Water
 *   spreads as a sheet on gentle slopes and gathers into threads on steep
 *   ones.
 * - `multiple`: the same with the exponent fixed at its gentlest value, so
 *   water always spreads.
 * - `single`: all of it to the steepest neighbour, so water always runs in
 *   threads.
 */
export type RoutingMode = 'adaptive' | 'multiple' | 'single';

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
  routing: 'adaptive',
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

/** Flow inputs with what never changes for a mesh: the sweep order and the flow neighbours. */
export interface FlowSurface extends FlowSurfaceInputs {
  /** Surfels from highest to lowest; equal heights by increasing index. */
  readonly order: Uint32Array;
  /** Each surfel's position in `order`. */
  readonly rank: Uint32Array;
  /** The surfels water can move to from surfel i are `flowIndices[flowOffsets[i]]` to `flowIndices[flowOffsets[i + 1]]`. */
  readonly flowOffsets: Uint32Array;
  readonly flowIndices: Uint32Array;
}

/**
 * Two surfels count as opposite faces of a thin part, which water must not
 * pass through, when their normals are more than this many degrees apart and
 * each lies behind the other's surface. Water reaches the far face of a thin
 * part only round its edge.
 */
export const THIN_PART_MIN_NORMAL_ANGLE_DEGREES = 120;

export interface FlowGraph {
  readonly fate: Uint8Array;
  /** Surfel i's outgoing edges are `targets[offsets[i]]` to `targets[offsets[i + 1]]`. */
  readonly offsets: Uint32Array;
  readonly targets: Uint32Array;
  /** Share of a surfel's water each edge carries; a surfel's shares sum to 1. */
  readonly fractions: Float64Array;
  /** Surfels in sweep order: every edge leads later in it. */
  readonly order: Uint32Array;
}

/**
 * Orders surfels for the sweep, highest first. Surfels at equal heights,
 * where float32 positions round to the same value, are ordered by how far
 * each lies along its own downhill direction, so water can still cross a
 * tilted run of surfels at one height; any remaining ties by index.
 */
export function prepareFlowSurface(inputs: FlowSurfaceInputs): FlowSurface {
  const { count, positions: p, normals: n } = inputs;
  const along = new Float64Array(count);
  const downhill: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    downhillDirection(n, i, downhill);
    along[i] = p[3 * i] * downhill[0] + p[3 * i + 1] * downhill[1] + p[3 * i + 2] * downhill[2];
  }
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[i] = i;
  order.sort((a, b) => p[3 * b + 1] - p[3 * a + 1] || along[a] - along[b] || a - b);
  const rank = new Uint32Array(count);
  for (let r = 0; r < count; r++) rank[order[r]] = r;

  const flow = inputs.neighbourRadius === undefined
    ? { offsets: inputs.neighbourOffsets, indices: inputs.neighbourIndices }
    : flowNeighbours(inputs, inputs.neighbourRadius);
  return { ...inputs, order, rank, flowOffsets: flow.offsets, flowIndices: flow.indices };
}

/**
 * Every surfel within `radius` that water can reach along the surface,
 * whatever its normal, so water crosses creases and wraps round convex
 * edges. The one exclusion is the opposite face of a thin part, which lies
 * within the radius but behind the surface.
 */
function flowNeighbours(inputs: FlowSurfaceInputs, radius: number): { offsets: Uint32Array; indices: Uint32Array } {
  const { count, positions: p, normals: n } = inputs;
  const grid = buildGrid(radius, p, count);
  const radiusSquared = radius * radius;
  const oppositeDot = Math.cos((THIN_PART_MIN_NORMAL_ANGLE_DEGREES * Math.PI) / 180);
  const offsets = new Uint32Array(count + 1);
  const indices: number[] = [];
  const found: number[] = [];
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
        if (behindI && behindJ) return;
      }
      found.push(j);
    });
    found.sort((a, b) => a - b);
    for (const j of found) indices.push(j);
    offsets[i + 1] = indices.length;
  }
  return { offsets, indices: new Uint32Array(indices) };
}

/**
 * Builds the flow graph for a choice of routing mode and drip threshold.
 *
 * For each surfel:
 * - Facing down beyond the drip threshold: drips to its landing surfel, or
 *   off the mesh.
 * - Otherwise its water goes to its strictly lower neighbours, by the slope
 *   to each, tan β_i: the drop over the horizontal distance, from positions
 *   as in terrain models, not from the surfel's normal. In `adaptive` routing
 *   the shares are (tan β_i)^p, with p rising from 1.1 on gentle slopes to
 *   10 at 45° and steeper (MFD-md, Qin et al. 2007). Qin's contour-length
 *   factor is left out: it comes from the eight directions of a grid, and
 *   surfel neighbourhoods have no fixed directions.
 * - Neighbours on the surfel's own side of the surface come first. Only a
 *   surfel with no lower neighbour on its own side looks across creases, to
 *   lower flow neighbours on other sides, with the same rule. Water then
 *   wraps round a sharp convex edge, or runs from a wall onto the floor,
 *   instead of stopping; it never leaks over an edge alongside its flow.
 * - With no lower neighbour at all, it is a low point. Facing up, it holds
 *   the water: it pools. Facing sideways or down, nothing holds the water:
 *   it drips from there, as water clinging round an edge falls from the
 *   edge's lowest point.
 *
 * Every edge leads to a strictly lower surfel, so water never climbs and one
 * sweep from the highest surfel down routes a rain event.
 */
export function buildFlowGraph(surface: FlowSurface, options: FlowOptions = defaultFlowOptions): FlowGraph {
  const { count, positions: p, normals: n, neighbourOffsets, neighbourIndices, flowOffsets, flowIndices, dripLanding, rank } = surface;
  const minDripDepth = Math.sin((options.dripThresholdDegrees * Math.PI) / 180);
  const routing = options.routing;

  const fate = new Uint8Array(count);
  const offsets = new Uint32Array(count + 1);
  const targets: number[] = [];
  const fractions: number[] = [];
  const candidates: number[] = [];
  const weights: number[] = [];

  const drip = (i: number) => {
    const landing = dripLanding[i];
    if (landing === NO_LANDING) {
      fate[i] = SurfelFate.dripOffMesh;
      return;
    }
    if (rank[landing] <= rank[i]) {
      throw new Error(`Surfel ${i} drips onto surfel ${landing}, which is not below it; rerun the precompute.`);
    }
    fate[i] = SurfelFate.drip;
    targets.push(landing);
    fractions.push(1);
  };

  /** Passes the water on: all to the steepest candidate, or split by (tan β_i)^p. */
  const emit = () => {
    let steepest = 0;
    for (let k = 1; k < weights.length; k++) if (weights[k] > weights[steepest]) steepest = k;
    if (routing === 'single') {
      targets.push(candidates[steepest]);
      fractions.push(1);
      return;
    }
    const gradient = weights[steepest];
    const exponent = routing === 'adaptive' ? partitionExponent(gradient) : GENTLEST_PARTITION_EXPONENT;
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
   * Fills `candidates` with surfel i's strictly lower neighbours from one
   * adjacency list and `weights` with the slope to each, tan β. With
   * `acrossCreases`, only neighbours on another side of the surface count.
   */
  const gatherCandidates = (i: number, adjacencyOffsets: Uint32Array, adjacency: Uint32Array, acrossCreases: boolean) => {
    candidates.length = 0;
    weights.length = 0;
    for (let k = adjacencyOffsets[i]; k < adjacencyOffsets[i + 1]; k++) {
      const j = adjacency[k];
      const drop = p[3 * i + 1] - p[3 * j + 1];
      if (!(drop > 0) || rank[j] <= rank[i]) continue;
      if (acrossCreases && normalsAgree(n, i, n, j)) continue;
      const dx = p[3 * j] - p[3 * i], dz = p[3 * j + 2] - p[3 * i + 2];
      const horizontal = Math.max(Math.hypot(dx, dz), VERTICAL_CHORD * drop);
      candidates.push(j);
      weights.push(drop / horizontal);
    }
  };

  for (let i = 0; i < count; i++) {
    const ny = n[3 * i + 1];

    if (-ny > minDripDepth) {
      drip(i);
      offsets[i + 1] = targets.length;
      continue;
    }

    fate[i] = SurfelFate.pool;
    gatherCandidates(i, neighbourOffsets, neighbourIndices, false);
    if (candidates.length === 0) gatherCandidates(i, flowOffsets, flowIndices, true);
    if (candidates.length > 0) {
      fate[i] = SurfelFate.flow;
      emit();
    } else if (ny <= 0) {
      drip(i);
    }
    offsets[i + 1] = targets.length;
  }

  return {
    fate,
    offsets,
    targets: new Uint32Array(targets),
    fractions: new Float64Array(fractions),
    order: surface.order,
  };
}

/**
 * Gravity (0, -1, 0) projected onto surfel i's tangent plane, normalised;
 * zero for a surfel facing straight up or down.
 */
function downhillDirection(normals: Float32Array, i: number, out: [number, number, number]): void {
  const nx = normals[3 * i], ny = normals[3 * i + 1], nz = normals[3 * i + 2];
  const slope = Math.sqrt(Math.max(0, 1 - ny * ny));
  const scale = slope > 0 ? 1 / slope : 0;
  out[0] = ny * nx * scale;
  out[1] = (ny * ny - 1) * scale;
  out[2] = ny * nz * scale;
}
