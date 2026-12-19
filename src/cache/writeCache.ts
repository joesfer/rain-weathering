import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { elementTypeOf, fileExtension, type CacheManifest, type QuantityEntry } from './format.ts';

export interface QuantityToWrite {
  readonly data: Float32Array | Uint32Array | Int32Array;
  readonly components: number;
  readonly description: string;
}

/**
 * Writes a cache folder, replacing any earlier one of the same name. Node
 * only: the page reads caches, it never writes them.
 */
export async function writeCache(
  folder: string,
  manifest: Omit<CacheManifest, 'quantities'>,
  quantities: Record<string, QuantityToWrite>,
): Promise<void> {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });

  const entries: QuantityEntry[] = [];
  for (const [name, quantity] of Object.entries(quantities)) {
    const type = elementTypeOf(quantity.data);
    const file = `${name}.${fileExtension[type]}`;
    // Typed arrays are little-endian on every platform this runs on.
    await writeFile(join(folder, file), new Uint8Array(quantity.data.buffer, quantity.data.byteOffset, quantity.data.byteLength));
    entries.push({ name, file, type, components: quantity.components, length: quantity.data.length, description: quantity.description });
  }
  const full: CacheManifest = { ...manifest, quantities: entries };
  await writeFile(join(folder, 'manifest.json'), `${JSON.stringify(full, null, 2)}\n`);
}

/**
 * Rewrites `index.json` in the folder holding all caches, listing every cache
 * folder in it, so the page can offer them.
 */
export async function writeCacheIndex(root: string): Promise<string[]> {
  const names: string[] = [];
  for (const name of (await readdir(root)).sort()) {
    const manifest = join(root, name, 'manifest.json');
    if (await stat(manifest).then(() => true, () => false)) names.push(name);
  }
  await writeFile(join(root, 'index.json'), `${JSON.stringify(names, null, 2)}\n`);
  return names;
}
