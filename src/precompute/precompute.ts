/**
 * Precomputes a surfel cache for a mesh.
 *
 *   npm run precompute -- <cantilever | teapot | path/to/mesh.ply> --spacing <s>
 *     [--seed <n>] [--visibility-rays <n>] [--rain-rays <n>]
 *
 * `--visibility-rays` sets the rays per surfel for sky visibility and
 * `--rain-rays` the rays per surfel for each wind direction; both default to
 * the constants in `src/rain/rainPrecompute.ts` and are recorded in the
 * manifest.
 *
 * Writes `public/cache/<mesh>-s<spacing>/` and refreshes `public/cache/index.json`.
 */
import { readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { cacheFolderName } from '../cache/format.ts';
import { writeCache, writeCacheIndex } from '../cache/writeCache.ts';
import { precomputeDripLandings } from '../flow/dripLanding.ts';
import { createCantilever } from '../mesh/cantilever.ts';
import { parsePly } from '../mesh/loadPly.ts';
import { createTeapot } from '../mesh/teapot.ts';
import type { TriangleMesh } from '../mesh/triangleMesh.ts';
import { precomputeRain, RAYS_PER_RAIN_DIRECTION, SKY_VISIBILITY_RAYS } from '../rain/rainPrecompute.ts';
import { precomputeSurfels } from './surfelPrecompute.ts';

const CACHE_ROOT = 'public/cache';

async function loadMesh(source: string): Promise<{ name: string; mesh: TriangleMesh }> {
  if (source === 'cantilever') return { name: 'cantilever', mesh: createCantilever() };
  if (source === 'teapot') return { name: 'teapot', mesh: createTeapot() };
  if (extname(source).toLowerCase() !== '.ply') throw new Error(`Only PLY meshes are supported: ${source}`);
  const bytes = await readFile(source);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return { name: basename(source, extname(source)), mesh: parsePly(buffer) };
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      spacing: { type: 'string' },
      seed: { type: 'string', default: '1' },
      'visibility-rays': { type: 'string', default: String(SKY_VISIBILITY_RAYS) },
      'rain-rays': { type: 'string', default: String(RAYS_PER_RAIN_DIRECTION) },
    },
  });
  const source = positionals[0];
  const spacing = Number(values.spacing);
  const seed = Number(values.seed);
  const skyVisibilityRays = Number(values['visibility-rays']);
  const raysPerRainDirection = Number(values['rain-rays']);
  const positiveInteger = (n: number) => Number.isInteger(n) && n > 0;
  if (!source || !(spacing > 0) || !Number.isInteger(seed) || !positiveInteger(skyVisibilityRays) || !positiveInteger(raysPerRainDirection)) {
    throw new Error('Usage: npm run precompute -- <cantilever | teapot | mesh.ply> --spacing <s> [--seed <n>] [--visibility-rays <n>] [--rain-rays <n>]');
  }

  const started = performance.now();
  const { name, mesh } = await loadMesh(source);
  const contents = precomputeSurfels(mesh, { meshName: name, meshSource: source, spacing, seed });
  const rainStarted = performance.now();
  const rain = precomputeRain(mesh, contents, { skyVisibilityRays, raysPerRainDirection });
  const rainSeconds = (performance.now() - rainStarted) / 1000;
  console.log(`Sky visibility and rain: ${(rain.raysCast / contents.manifest.surfelCount).toFixed(0)} rays per surfel, ${(rain.raysCast / rainSeconds / 1000).toFixed(0)}k rays/s, ${rainSeconds.toFixed(1)} s`);
  const quantities = { ...contents.quantities, ...precomputeDripLandings(mesh, contents), ...rain.quantities };
  const folder = join(CACHE_ROOT, cacheFolderName(name, spacing));
  await writeCache(folder, { ...contents.manifest, rain: rain.manifest }, quantities);
  await writeCacheIndex(CACHE_ROOT);

  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`${contents.manifest.surfelCount} surfels from ${contents.manifest.mesh.triangleCount} triangles in ${seconds} s → ${folder}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
