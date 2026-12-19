import { surfelQuantityNames as q } from '../cache/format.ts';
import type { Cache } from '../cache/readCache.ts';
import { logMapping, viridisColour, type ColourMapping } from '../viewer/colourMapping.ts';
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
  /** Accumulated flow and drip points, recomputed after each `update`. */
  readonly attributes: ReadonlyMap<string, SurfelAttribute>;
  /** The current flow graph and the water routed over it. */
  current(): { readonly graph: FlowGraph; readonly routed: RoutedWater };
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
    ['flow', {
      label: 'Accumulated flow (log)',
      values: () => {
        const values = Float32Array.from(routed.accumulated);
        return { values, mapping: logMapping(values) };
      },
    }],
    ['drips', { label: 'Drip points', values: () => ({ values: dripCategories(graph), mapping: dripPointMapping }) }],
  ]);

  return {
    settings,
    attributes,
    update,
    current: () => ({ graph, routed }),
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
const dripPointMapping: ColourMapping = {
  kind: 'categorical',
  categories: [
    { label: 'other', colour: viridisColour(0) },
    { label: 'drips off the mesh', colour: viridisColour(0.3) },
    { label: 'drips onto the mesh', colour: viridisColour(0.7) },
    { label: 'drip landing', colour: viridisColour(1) },
  ],
};

/** Each surfel's index into `dripPointMapping`'s categories; landing overrides the rest. */
function dripCategories(graph: FlowGraph): Float32Array {
  const count = graph.fate.length;
  const categories = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const fate = graph.fate[i];
    categories[i] = fate === SurfelFate.drip ? 2 : fate === SurfelFate.dripOffMesh ? 1 : 0;
  }
  for (let i = 0; i < count; i++) {
    if (graph.fate[i] === SurfelFate.drip) categories[graph.targets[graph.offsets[i]]] = 3;
  }
  return categories;
}
