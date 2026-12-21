import { surfelQuantityNames as q } from '../cache/format.ts';
import type { Cache } from '../cache/readCache.ts';
import { loadRainAttributes } from '../rain/rainAttributes.ts';
import { directionMapping, linearMapping, type MappedValues } from './colourMapping.ts';

/** A per-surfel quantity the page can show. */
export interface SurfelAttribute {
  readonly label: string;
  /** The quantity's current values and their colour mapping. */
  values(): MappedValues;
}

/**
 * An attribute for a fixed scalar per surfel, spanning the ramp from its
 * smallest value to its largest. Values given as a function are computed
 * the first time they are shown.
 */
export function scalarAttribute(label: string, source: Float32Array | (() => Float32Array)): SurfelAttribute {
  let mapped: MappedValues | undefined;
  return {
    label,
    values() {
      if (!mapped) {
        const values = typeof source === 'function' ? source() : source;
        mapped = { values, mapping: linearMapping(values) };
      }
      return mapped;
    },
  };
}

export interface LoadedSurfels {
  readonly count: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly areas: Float32Array;
  readonly attributes: ReadonlyMap<string, SurfelAttribute>;
}

export async function loadSurfels(cache: Cache): Promise<LoadedSurfels> {
  const count = cache.manifest.surfelCount;
  const [positions, normals, areas, offsets] = await Promise.all([
    cache.load(q.surfelPositions, 'float32'),
    cache.load(q.surfelNormals, 'float32'),
    cache.load(q.surfelAreas, 'float32'),
    cache.load(q.neighbourOffsets, 'uint32'),
  ]);

  const neighbourCounts = new Float32Array(count);
  for (let i = 0; i < count; i++) neighbourCounts[i] = offsets[i + 1] - offsets[i];
  const heights = new Float32Array(count);
  for (let i = 0; i < count; i++) heights[i] = positions[3 * i + 1];

  const attributes = new Map<string, SurfelAttribute>([
    ['normal', { label: 'Normal', values: () => ({ values: normals, mapping: directionMapping }) }],
    ['area', scalarAttribute('Area', areas)],
    ['neighbours', scalarAttribute('Neighbour count', neighbourCounts)],
    ['height', scalarAttribute('Height', heights)],
    ...await loadRainAttributes(cache),
  ]);
  return { count, positions, normals, areas, attributes };
}
