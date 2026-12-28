/**
 * Writes the cantilever's surfels, neighbour graph and flow graph as JSON, for
 * the diagrams drawn by scripts/diagrams/surfel_graph.py. Running the real
 * sampling and flow code keeps those diagrams true to the implementation.
 *
 *     npx tsx scripts/export-diagram-data.mts <out.json>
 */
import { writeFileSync } from 'node:fs';
import { createCantilever } from '../src/mesh/cantilever.ts';
import { buildNeighbourGraph } from '../src/surfels/neighbourGraph.ts';
import { sampleSurfels } from '../src/surfels/sampling.ts';
import { findDripLandings } from '../src/flow/dripLanding.ts';
import { buildFlowGraph, defaultFlowOptions, prepareFlowSurface } from '../src/flow/flowGraph.ts';

const out = process.argv[2];
if (!out) throw new Error('usage: export-diagram-data.mts <out.json>');
const spacing = 0.05;
const mesh = createCantilever();
const surfels = sampleSurfels(mesh, { spacing, seed: 1 });
const neighbours = buildNeighbourGraph(surfels, 2 * spacing);
const dripLanding = findDripLandings(mesh, surfels, spacing);
const surface = prepareFlowSurface({
  count: surfels.count,
  positions: surfels.positions,
  normals: surfels.normals,
  neighbourOffsets: neighbours.offsets,
  neighbourIndices: neighbours.indices,
  dripLanding,
  neighbourRadius: 2 * spacing,
});
const graph = buildFlowGraph(surface);
const bySlope = buildFlowGraph(surface, { ...defaultFlowOptions, routing: 'adaptive' });
writeFileSync(out, JSON.stringify({
  spacing,
  P: Array.from(surfels.positions), N: Array.from(surfels.normals),
  no: Array.from(neighbours.offsets), ni: Array.from(neighbours.indices),
  fo: Array.from(surface.flowOffsets), fi: Array.from(surface.flowIndices),
  so: Array.from(bySlope.offsets), st: Array.from(bySlope.targets), sf: Array.from(bySlope.fractions),
  go: Array.from(graph.offsets), gt: Array.from(graph.targets), gf: Array.from(graph.fractions),
}));
