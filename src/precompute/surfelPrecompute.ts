import { CACHE_FORMAT_VERSION, surfelQuantityNames as q, type CacheManifest } from '../cache/format.ts';
import type { QuantityToWrite } from '../cache/writeCache.ts';
import { surfaceArea, triangleCount, type TriangleMesh } from '../mesh/triangleMesh.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../surfels/neighbourGraph.ts';
import { sampleSurfels } from '../surfels/sampling.ts';

export interface SurfelPrecomputeOptions {
  readonly meshName: string;
  readonly meshSource: string;
  readonly spacing: number;
  readonly seed: number;
}

export interface CacheContents {
  readonly manifest: Omit<CacheManifest, 'quantities'>;
  readonly quantities: Record<string, QuantityToWrite>;
}

/** Samples a mesh into surfels and their neighbour graph, ready to cache. */
export function precomputeSurfels(mesh: TriangleMesh, options: SurfelPrecomputeOptions): CacheContents {
  const { spacing, seed } = options;
  const surfels = sampleSurfels(mesh, { spacing, seed });
  const neighbourRadius = NEIGHBOUR_RADIUS_IN_SPACINGS * spacing;
  const graph = buildNeighbourGraph(surfels, neighbourRadius);

  return {
    manifest: {
      formatVersion: CACHE_FORMAT_VERSION,
      mesh: {
        name: options.meshName,
        source: options.meshSource,
        vertexCount: mesh.positions.length / 3,
        triangleCount: triangleCount(mesh),
        surfaceArea: surfaceArea(mesh),
      },
      spacing,
      seed,
      neighbourRadius,
      surfelCount: surfels.count,
    },
    quantities: {
      [q.meshPositions]: { data: mesh.positions, components: 3, description: 'Mesh vertex positions, y up.' },
      [q.meshNormals]: { data: mesh.normals, components: 3, description: 'Mesh vertex normals.' },
      [q.meshIndices]: { data: mesh.indices, components: 3, description: 'Mesh triangles as vertex indices.' },
      [q.surfelPositions]: { data: surfels.positions, components: 3, description: 'Surfel positions on the surface.' },
      [q.surfelNormals]: { data: surfels.normals, components: 3, description: 'Surfel normals, interpolated from the mesh.' },
      [q.surfelAreas]: { data: surfels.areas, components: 1, description: 'Area of the patch of surface each surfel stands for.' },
      [q.neighbourOffsets]: { data: graph.offsets, components: 1, description: 'Neighbour graph row offsets: surfel i\'s neighbours are neighbourIndices[offsets[i]] to neighbourIndices[offsets[i + 1]].' },
      [q.neighbourIndices]: { data: graph.indices, components: 1, description: 'Neighbour graph: same-side surfels within neighbourRadius.' },
    },
  };
}
