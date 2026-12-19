import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { openCache } from '../cache/readCache.ts';
import { writeCache } from '../cache/writeCache.ts';
import { createCantilever } from '../mesh/cantilever.ts';
import { precomputeSurfels } from '../precompute/surfelPrecompute.ts';
import { precomputeDripLandings } from './dripLanding.ts';
import { loadFlowView } from './flowView.ts';

const root = await mkdtemp(join(tmpdir(), 'flow-view-'));
afterAll(() => rm(root, { recursive: true, force: true }));

describe('loadFlowView', () => {
  it('routes rain from a cache and recomputes its values after a settings change', async () => {
    const mesh = createCantilever();
    const contents = precomputeSurfels(mesh, { meshName: 'cantilever', meshSource: 'cantilever', spacing: 0.1, seed: 1 });
    const folder = join(root, 'cantilever-s0.1');
    await writeCache(folder, contents.manifest, { ...contents.quantities, ...precomputeDripLandings(mesh, contents) });
    const cache = await openCache(async (file) => {
      const bytes = await readFile(join(folder, file));
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    });

    const view = (await loadFlowView(cache))!;
    // Flat tops hold their rain except along their rims, which drain over
    // the edge; the incline's runs off its lower edge and drips off the
    // mesh. At this coarse spacing the rims are a large share.
    expect(view.summary()).toMatch(/6\d\.\d% pooled, 3\d\.\d% off the mesh/);
    const film = view.attributes.get('flow')!.values().values;
    expect(film.length).toBe(cache.manifest.surfelCount);

    view.settings.routing = 'single';
    view.update();
    expect(view.attributes.get('flow')!.values().values).not.toEqual(film);
    expect(view.attributes.get('drips')!.values().values.length).toBe(cache.manifest.surfelCount);
  });
});
