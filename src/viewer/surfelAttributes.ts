import { surfelQuantityNames as q } from '../cache/format.ts';
import type { Cache } from '../cache/readCache.ts';
import { loadRainAttributes } from '../rain/rainAttributes.ts';
import { colourDirections, colourScalars } from './colourRamp.ts';

/** A per-surfel quantity the page can colour surfels by. */
export interface SurfelAttribute {
  readonly label: string;
  /** One RGB colour per surfel, components in [0, 1]. */
  colours(): Float32Array;
}

export interface LoadedSurfels {
  readonly count: number;
  readonly positions: Float32Array;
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
    ['normal', { label: 'Normal', colours: () => colourDirections(normals) }],
    ['area', { label: 'Area', colours: () => colourScalars(areas) }],
    ['neighbours', { label: 'Neighbour count', colours: () => colourScalars(neighbourCounts) }],
    ['height', { label: 'Height', colours: () => colourScalars(heights) }],
    ...await loadRainAttributes(cache),
  ]);
  return { count, positions, attributes };
}
