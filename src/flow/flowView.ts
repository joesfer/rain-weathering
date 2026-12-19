import { surfelQuantityNames as q } from '../cache/format.ts';
import type { Cache } from '../cache/readCache.ts';
import { colourLogScalars, viridis } from '../viewer/colourRamp.ts';
import type { SurfelAttribute } from '../viewer/surfelAttributes.ts';
import { flowQuantityNames } from './dripLanding.ts';
import { buildFlowGraph, defaultFlowOptions, prepareFlowSurface, SurfelFate, type FlowGraph, type RoutingMode } from './flowGraph.ts';
import { routeRain, uniformRain, type RoutedWater } from './routing.ts';

/** The page's flow parameters, edited in place by its controls. */
export interface FlowSettings {
  routing: RoutingMode;
  dripThresholdDegrees: number;
}

export interface FlowView {
  readonly settings: FlowSettings;
  /** Accumulated flow and drip points, recoloured after each `update`. */
  readonly attributes: ReadonlyMap<string, SurfelAttribute>;
  /** Rebuilds the flow graph and reroutes the rain after a settings change. */
  update(): void;
  /** One line on where the rain went. */
  summary(): string;
}

/**
 * Routes uniform rain over a cache's surfels for the page, or returns null
 * for a cache without drip landings.
 */
export async function loadFlowView(cache: Cache): Promise<FlowView | null> {
  if (!cache.has(flowQuantityNames.dripLanding)) return null;
  const [positions, normals, areas, neighbourOffsets, neighbourIndices, dripLanding] = await Promise.all([
    cache.load(q.surfelPositions, 'float32'),
    cache.load(q.surfelNormals, 'float32'),
    cache.load(q.surfelAreas, 'float32'),
    cache.load(q.neighbourOffsets, 'uint32'),
    cache.load(q.neighbourIndices, 'uint32'),
    cache.load(flowQuantityNames.dripLanding, 'int32'),
  ]);
  const count = cache.manifest.surfelCount;
  const surface = prepareFlowSurface({
    count, positions, normals, neighbourOffsets, neighbourIndices, dripLanding,
    neighbourRadius: cache.manifest.neighbourRadius,
  });
  const rain = uniformRain(normals, areas);
  const settings: FlowSettings = { ...defaultFlowOptions };
  let graph: FlowGraph;
  let routed: RoutedWater;
  const update = () => {
    graph = buildFlowGraph(surface, settings);
    routed = routeRain(graph, rain);
  };
  update();

  const attributes = new Map<string, SurfelAttribute>([
    ['flow', { label: 'Accumulated flow (log)', colours: () => colourLogScalars(routed.accumulated) }],
    ['drips', { label: 'Drip points', colours: () => colourDripPoints(graph) }],
  ]);

  return {
    settings,
    attributes,
    update,
    summary() {
      let pooled = 0;
      for (const water of routed.pooled) pooled += water;
      const share = (water: number) => `${((100 * water) / (routed.rainTotal || 1)).toFixed(1)}%`;
      return `rain ${routed.rainTotal.toPrecision(3)}: ${share(pooled)} pooled, ${share(routed.leaving)} off the mesh`;
    },
  };
}

/**
 * Drip sources whose drops land on the mesh in green, those whose drops leave
 * it in blue, landing surfels in yellow, and every other surfel dark.
 */
function colourDripPoints(graph: FlowGraph): Float32Array {
  const count = graph.fate.length;
  const colours = new Float32Array(3 * count);
  for (let i = 0; i < count; i++) {
    const fate = graph.fate[i];
    viridis(fate === SurfelFate.drip ? 0.7 : fate === SurfelFate.dripOffMesh ? 0.3 : 0, colours, 3 * i);
  }
  for (let i = 0; i < count; i++) {
    if (graph.fate[i] === SurfelFate.drip) viridis(1, colours, 3 * graph.targets[graph.offsets[i]]);
  }
  return colours;
}
