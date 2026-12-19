/**
 * The precompute cache: everything that depends only on the mesh and the
 * surfel spacing, written once and loaded by the page.
 *
 * A cache is a folder holding `manifest.json` and one raw little-endian
 * typed-array file per quantity. The page and any other precompute
 * implementation (for example an Embree-based one) rely on this format, so
 * change it only by adding quantities or by bumping the format version.
 */
export const CACHE_FORMAT_VERSION = 1;

export type ElementType = 'float32' | 'uint32' | 'int32';

export type TypedArrayOf<T extends ElementType> =
  T extends 'float32' ? Float32Array : T extends 'uint32' ? Uint32Array : Int32Array;

export interface QuantityEntry {
  readonly name: string;
  readonly file: string;
  readonly type: ElementType;
  /** Values per element: 3 for a position, 1 for a scalar. */
  readonly components: number;
  /** Total number of values in the file. */
  readonly length: number;
  readonly description: string;
}

export interface CacheManifest {
  readonly formatVersion: number;
  readonly mesh: {
    readonly name: string;
    readonly source: string;
    readonly vertexCount: number;
    readonly triangleCount: number;
    readonly surfaceArea: number;
  };
  readonly spacing: number;
  readonly seed: number;
  readonly neighbourRadius: number;
  readonly surfelCount: number;
  readonly quantities: readonly QuantityEntry[];
  /** Present when the cache holds sky visibility and rain flux. */
  readonly rain?: RainManifest;
}

/**
 * How sky visibility and rain flux were gathered. Wind direction k blows
 * towards azimuth `windAzimuthsDegrees[k]`, measured in the xz plane from +x
 * towards +z; rain then falls along the unit vector `rainDirections[k]`, the
 * downward vertical tilted by `windTiltDegrees` towards that azimuth.
 */
export interface RainManifest {
  /** Rays per surfel for sky visibility, cosine-distributed about its normal. */
  readonly skyVisibilityRays: number;
  readonly windAzimuthsDegrees: readonly number[];
  readonly windTiltDegrees: number;
  readonly rainDirections: readonly (readonly [number, number, number])[];
  /** Half-angle of the cone of directions sampled around each rain direction. */
  readonly coneHalfAngleDegrees: number;
  /** Rays per surfel per rain direction, sampled in its cone. */
  readonly raysPerRainDirection: number;
}

/** The quantities every cache holds; later parts of the simulation add more. */
export const surfelQuantityNames = {
  meshPositions: 'meshPositions',
  meshNormals: 'meshNormals',
  meshIndices: 'meshIndices',
  surfelPositions: 'surfelPositions',
  surfelNormals: 'surfelNormals',
  surfelAreas: 'surfelAreas',
  neighbourOffsets: 'neighbourOffsets',
  neighbourIndices: 'neighbourIndices',
} as const;

export const fileExtension: Record<ElementType, string> = {
  float32: 'f32',
  uint32: 'u32',
  int32: 'i32',
};

export function elementTypeOf(data: Float32Array | Uint32Array | Int32Array): ElementType {
  if (data instanceof Float32Array) return 'float32';
  if (data instanceof Uint32Array) return 'uint32';
  return 'int32';
}

/** Folder name for a mesh at a spacing, such as `cantilever-s0.05`. */
export function cacheFolderName(meshName: string, spacing: number): string {
  return `${meshName}-s${spacing}`;
}

export function viewAs<T extends ElementType>(type: T, bytes: ArrayBuffer): TypedArrayOf<T> {
  switch (type) {
    case 'float32': return new Float32Array(bytes) as TypedArrayOf<T>;
    case 'uint32': return new Uint32Array(bytes) as TypedArrayOf<T>;
    default: return new Int32Array(bytes) as TypedArrayOf<T>;
  }
}
