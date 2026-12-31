import {
  DataArrayTexture, DataTexture, FloatType, NearestFilter, RedFormat, RGBAFormat, UnsignedByteType, Vector3, type IUniform, type TypedArray,
} from 'three';
import { DEFAULT_KERNEL_RADIUS_IN_SPACINGS } from '../../src/viewer/fieldKernel.ts';
import { buildLookupGrid, type LookupGrid } from '../../src/viewer/lookupGrid.ts';
import { SAME_SIDE_MIN_DOT } from '../../src/surfels/surfels.ts';

/** Texels per row of every per-surfel texture. */
const ROW = 256;
const CELL_ROW = 1024;

/**
 * Surfels in textures, and the GLSL that blends their values at a point: the
 * sum in `src/viewer/fieldKernel.ts`, in WebGL 2 because not every reader's
 * browser has WebGPU.
 */
export class SurfelField {
  readonly grid: LookupGrid;
  readonly uniforms: Record<string, IUniform>;
  private readonly padded: number;

  /** `extra` is one more value per surfel, kept beside its normal. */
  constructor(positions: Float32Array, normals: Float32Array, spacing: number, extra?: ArrayLike<number>) {
    const count = positions.length / 3;
    this.padded = ROW * Math.ceil(count / ROW);
    this.grid = buildLookupGrid(positions, normals, DEFAULT_KERNEL_RADIUS_IN_SPACINGS * spacing);
    const { order, origin, dims, cellStart, cellSize } = this.grid;
    const place = new Float32Array(4 * this.padded), facing = new Float32Array(4 * this.padded);
    for (let k = 0; k < count; k++) {
      for (let c = 0; c < 3; c++) {
        place[4 * k + c] = this.grid.positions[3 * k + c];
        facing[4 * k + c] = this.grid.normals[3 * k + c];
      }
      facing[4 * k + 3] = extra?.[order[k]] ?? 0;
    }
    const cells = new Float32Array(CELL_ROW * Math.ceil(cellStart.length / CELL_ROW));
    cells.set(cellStart);
    this.uniforms = {
      place: { value: floats(place, ROW, 4) },
      facing: { value: floats(facing, ROW, 4) },
      cells: { value: floats(cells, CELL_ROW, 1) },
      gridOrigin: { value: new Vector3(...origin) },
      gridDims: { value: new Vector3(...dims) },
      reach: { value: cellSize },
    };
  }

  /** An array of frames, four bytes per surfel in each. Fill it with `setFrame`. */
  frames(count: number): DataArrayTexture {
    const texture = new DataArrayTexture(new Uint8Array(4 * this.padded * count), ROW, this.padded / ROW, count);
    texture.format = RGBAFormat;
    texture.type = UnsignedByteType;
    texture.needsUpdate = true;
    return texture;
  }

  /** Copies one frame, given in the surfels' own order, into the grid's order. */
  setFrame(texture: DataArrayTexture, frame: number, values: Uint8Array): void {
    const { order } = this.grid;
    const from = new Uint32Array(values.buffer, values.byteOffset, order.length);
    const to = new Uint32Array((texture.image.data as Uint8Array).buffer);
    for (let k = 0; k < order.length; k++) to[frame * this.padded + k] = from[order[k]];
  }

  /** A texture holding one value per surfel, and a function to change them. */
  values(): { texture: DataTexture; set(values: ArrayLike<number>): void } {
    const data = new Float32Array(this.padded);
    const texture = floats(data, ROW, 1);
    const { order } = this.grid;
    return {
      texture,
      set(values) {
        for (let k = 0; k < order.length; k++) data[k] = values[order[k]];
        texture.needsUpdate = true;
      },
    };
  }
}

/** Declares what `forEachSurfel` reads. */
export const FIELD_GLSL = `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
  precision highp sampler2DArray;
  uniform sampler2D place, facing, cells;
  uniform vec3 gridOrigin, gridDims;
  /** The kernel radius. */
  uniform float reach;
  int cellStart(int c) { return int(texelFetch(cells, ivec2(c % ${CELL_ROW}, c / ${CELL_ROW}), 0).r); }
`;

/**
 * GLSL that runs `body` for each surfel within the kernel radius of `x` and
 * on the same side of the surface as the normal `n`. `body` sees the
 * surfel's `texel`, its normal and extra value `f`, and its weight `w`.
 */
export const forEachSurfel = (x: string, n: string, body: string) => `{
  ivec3 size = ivec3(gridDims);
  ivec3 cell = ivec3(floor((${x} - gridOrigin) / reach));
  int x0 = max(cell.x - 1, 0), x1 = min(cell.x + 1, size.x - 1);
  if (x0 <= x1)
  for (int z = max(cell.z - 1, 0); z <= min(cell.z + 1, size.z - 1); z++)
  for (int y = max(cell.y - 1, 0); y <= min(cell.y + 1, size.y - 1); y++) {
    int row = size.x * (y + size.y * z);
    int end = cellStart(row + x1 + 1);
    for (int k = cellStart(row + x0); k < end; k++) {
      ivec2 texel = ivec2(k % ${ROW}, k / ${ROW});
      float q = distance(texelFetch(place, texel, 0).xyz, ${x}) / reach;
      if (q >= 1.0) continue;
      vec4 f = texelFetch(facing, texel, 0);
      if (dot(f.xyz, ${n}) < ${SAME_SIDE_MIN_DOT.toFixed(6)}) continue;
      float a = 1.0 - q;
      float w = a * a * a * a * (4.0 * q + 1.0);
      ${body}
    }
  }
}`;

function floats(data: TypedArray, width: number, channels: 1 | 4): DataTexture {
  const t = new DataTexture(data as Float32Array<ArrayBuffer>, width, data.length / channels / width, channels === 4 ? RGBAFormat : RedFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}
