import { CACHE_FORMAT_VERSION, viewAs, type CacheManifest, type ElementType, type QuantityEntry, type TypedArrayOf } from './format.ts';

/** Fetches one file of a cache folder by name. */
export type ReadBytes = (file: string) => Promise<ArrayBuffer>;

export interface Cache {
  readonly manifest: CacheManifest;
  has(name: string): boolean;
  /** Loads a quantity, checking its type and length against the manifest. */
  load<T extends ElementType>(name: string, type: T): Promise<TypedArrayOf<T>>;
}

/**
 * Opens a cache through `readBytes`, which the page implements with `fetch`
 * and tests with the file system.
 */
export async function openCache(readBytes: ReadBytes): Promise<Cache> {
  const manifest = JSON.parse(new TextDecoder().decode(await readBytes('manifest.json'))) as CacheManifest;
  if (manifest.formatVersion !== CACHE_FORMAT_VERSION) {
    throw new Error(`Cache format ${manifest.formatVersion} is not the supported format ${CACHE_FORMAT_VERSION}; rerun the precompute.`);
  }
  const entries = new Map<string, QuantityEntry>(manifest.quantities.map((q) => [q.name, q]));

  return {
    manifest,
    has: (name) => entries.has(name),
    async load<T extends ElementType>(name: string, type: T): Promise<TypedArrayOf<T>> {
      const entry = entries.get(name);
      if (!entry) throw new Error(`The cache has no quantity named ${name}.`);
      if (entry.type !== type) throw new Error(`Quantity ${name} is ${entry.type}, not ${type}.`);
      const data = viewAs(type, await readBytes(entry.file));
      if (data.length !== entry.length) {
        throw new Error(`Quantity ${name} holds ${data.length} values; the manifest says ${entry.length}.`);
      }
      return data;
    },
  };
}
