import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createCantilever } from '../mesh/cantilever.ts';
import { precomputeSurfels } from '../precompute/surfelPrecompute.ts';
import { surfelQuantityNames as q } from './format.ts';
import { openCache } from './readCache.ts';
import { writeCache, writeCacheIndex } from './writeCache.ts';

const root = await mkdtemp(join(tmpdir(), 'surfel-cache-'));
afterAll(() => rm(root, { recursive: true, force: true }));

describe('surfel cache', () => {
  it('reads back exactly what was written', async () => {
    const contents = precomputeSurfels(createCantilever(), { meshName: 'cantilever', meshSource: 'cantilever', spacing: 0.1, seed: 3 });
    const folder = join(root, 'cantilever-s0.1');
    await writeCache(folder, contents.manifest, contents.quantities);

    const cache = await openCache(async (file) => {
      const bytes = await readFile(join(folder, file));
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    });
    expect(cache.manifest.surfelCount).toBe(contents.manifest.surfelCount);
    expect(await cache.load(q.surfelPositions, 'float32')).toEqual(contents.quantities[q.surfelPositions].data);
    expect(await cache.load(q.neighbourIndices, 'uint32')).toEqual(contents.quantities[q.neighbourIndices].data);
    await expect(cache.load(q.surfelAreas, 'uint32')).rejects.toThrow(/float32/);

    expect(await writeCacheIndex(root)).toEqual(['cantilever-s0.1']);
  });
});
