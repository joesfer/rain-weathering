import {
  BufferAttribute, BufferGeometry, DataArrayTexture, DataTexture, FloatType, GLSL3, Mesh, NearestFilter, RedFormat, RGBAFormat,
  ShaderMaterial, UnsignedByteType, Vector2, Vector3, type TypedArray,
} from 'three';
import { createTeapot } from '../../src/mesh/teapot.ts';
import { DEFAULT_KERNEL_RADIUS_IN_SPACINGS } from '../../src/viewer/fieldKernel.ts';
import { buildLookupGrid, type LookupGrid } from '../../src/viewer/lookupGrid.ts';
import { SAME_SIDE_MIN_DOT } from '../../src/surfels/surfels.ts';
import type { FigureScene } from '../scene.ts';
import { FRAME_COUNT, type Water } from './messages.ts';

/** Texels per row of every per-surfel texture. */
const ROW = 256;
const CELL_ROW = 1024;

/**
 * The teapot, coloured per pixel from the surfels around it: the sum in
 * `src/viewer/fieldKernel.ts`, in WebGL 2 because not every reader's browser
 * has WebGPU.
 */
export class TeapotMesh {
  readonly mesh: Mesh;
  private readonly grid: LookupGrid;
  private readonly material: ShaderMaterial;
  private readonly frames = new Map<Water, DataArrayTexture>();

  constructor(scene: FigureScene) {
    const { positions, normals, spacing, skyVisibility } = scene;
    const count = scene.areas.length;
    const radius = DEFAULT_KERNEL_RADIUS_IN_SPACINGS * spacing;
    this.grid = buildLookupGrid(positions, normals, radius);
    const { order, origin, dims, cellStart } = this.grid;
    const place = new Float32Array(4 * paddedCount(count, ROW));
    const facing = new Float32Array(4 * paddedCount(count, ROW));
    for (let k = 0; k < count; k++) {
      for (let c = 0; c < 3; c++) {
        place[4 * k + c] = this.grid.positions[3 * k + c];
        facing[4 * k + c] = this.grid.normals[3 * k + c];
      }
      facing[4 * k + 3] = skyVisibility[order[k]];
    }
    const cells = new Float32Array(paddedCount(cellStart.length, CELL_ROW));
    cells.set(cellStart);

    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: {
        place: { value: texture(place, ROW, RGBAFormat) },
        facing: { value: texture(facing, ROW, RGBAFormat) },
        cells: { value: texture(cells, CELL_ROW, RedFormat) },
        colours: { value: null },
        origin: { value: new Vector3(...origin) },
        dims: { value: new Vector3(...dims) },
        radius: { value: radius },
        frame: { value: new Vector2() },
      },
      vertexShader: `
        out vec3 at;
        out vec3 modelNormal;
        out vec3 viewNormal;
        out vec3 viewAt;
        void main() {
          at = position;
          modelNormal = normal;
          viewNormal = normalMatrix * normal;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          viewAt = view.xyz;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        precision highp float;
        precision highp int;
        precision highp sampler2DArray;
        uniform sampler2D place, facing, cells;
        uniform sampler2DArray colours;
        uniform vec3 origin, dims;
        uniform float radius;
        /** The frame to show, and how far on to the next. */
        uniform vec2 frame;
        in vec3 at, modelNormal, viewNormal, viewAt;
        out vec4 shown;

        int cellStart(int c) { return int(texelFetch(cells, ivec2(c % ${CELL_ROW}, c / ${CELL_ROW}), 0).r); }

        void main() {
          // The mesh's inside shows only in the gap round the lid.
          float side = gl_FrontFacing ? 1.0 : -1.0;
          vec3 n = side * normalize(modelNormal);
          ivec3 size = ivec3(dims);
          ivec3 cell = ivec3(floor((at - origin) / radius));
          int x0 = max(cell.x - 1, 0), x1 = min(cell.x + 1, size.x - 1);
          int layer = int(frame.x), next = min(layer + 1, ${FRAME_COUNT - 1});
          vec4 sum = vec4(0.0);
          float sky = 0.0, total = 0.0;
          if (x0 <= x1)
          for (int z = max(cell.z - 1, 0); z <= min(cell.z + 1, size.z - 1); z++)
          for (int y = max(cell.y - 1, 0); y <= min(cell.y + 1, size.y - 1); y++) {
            int row = size.x * (y + size.y * z);
            int end = cellStart(row + x1 + 1);
            for (int k = cellStart(row + x0); k < end; k++) {
              ivec2 texel = ivec2(k % ${ROW}, k / ${ROW});
              float q = distance(texelFetch(place, texel, 0).xyz, at) / radius;
              if (q >= 1.0) continue;
              vec4 f = texelFetch(facing, texel, 0);
              if (dot(f.xyz, n) < ${SAME_SIDE_MIN_DOT.toFixed(6)}) continue;
              float a = 1.0 - q;
              float w = a * a * a * a * (4.0 * q + 1.0);
              sum += w * mix(texelFetch(colours, ivec3(texel, layer), 0), texelFetch(colours, ivec3(texel, next), 0), frame.y);
              sky += w * f.w;
              total += w;
            }
          }
          if (total > 0.0) { sum /= total; sky /= total; }
          vec3 colour = sum.rgb * sum.rgb;
          float bare = sum.a;

          vec3 vn = side * normalize(viewNormal), toEye = normalize(-viewAt);
          vec3 key = normalize(vec3(-0.45, 0.7, 0.65));
          float diffuse = max(dot(vn, key), 0.0);
          vec3 light = vec3(1.9) * diffuse + vec3(0.95, 1.0, 1.08) * (0.35 + 1.0 * sky);
          // A soft studio reflection that fades as the layers dull the metal.
          vec3 mirrored = reflect(-toEye, vn);
          float studio = 0.25 + 0.75 * smoothstep(-0.2, 0.9, mirrored.y) + 2.5 * pow(max(dot(mirrored, key), 0.0), 24.0);
          float edge = pow(1.0 - max(dot(vn, toEye), 0.0), 5.0);
          vec3 lit = colour * light * mix(1.0, 0.3, bare) + bare * colour * studio * 0.8 + (0.02 + 0.10 * edge) * studio;
          shown = vec4(pow(lit / (1.0 + 0.25 * lit), vec3(1.0 / 2.2)), 1.0);
        }`,
      side: 2,
    });

    const source = createTeapot(48);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(source.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(source.normals, 3));
    geometry.setIndex(new BufferAttribute(source.indices, 1));
    this.mesh = new Mesh(geometry, this.material);
    this.mesh.visible = false;
  }

  /** Takes the worker's frames, reordered to the grid's order. */
  addFrames(water: Water, frames: Uint8Array): void {
    const { order } = this.grid;
    const count = order.length, padded = paddedCount(count, ROW);
    const data = new Uint8Array(4 * padded * FRAME_COUNT);
    const from = new Uint32Array(frames.buffer, frames.byteOffset, frames.length / 4), to = new Uint32Array(data.buffer);
    for (let f = 0; f < FRAME_COUNT; f++) for (let k = 0; k < count; k++) to[f * padded + k] = from[f * count + order[k]];
    const array = new DataArrayTexture(data, ROW, padded / ROW, FRAME_COUNT);
    array.format = RGBAFormat;
    array.type = UnsignedByteType;
    array.needsUpdate = true;
    this.frames.set(water, array);
  }

  has(water: Water): boolean {
    return this.frames.has(water);
  }

  show(water: Water, frame: number): void {
    const { colours, frame: shown } = this.material.uniforms;
    colours.value = this.frames.get(water);
    shown.value.set(Math.floor(frame), frame - Math.floor(frame));
    this.mesh.visible = true;
  }
}

const paddedCount = (count: number, row: number) => row * Math.ceil(count / row);

function texture(data: TypedArray, width: number, format: typeof RGBAFormat | typeof RedFormat): DataTexture {
  const channels = format === RGBAFormat ? 4 : 1;
  const t = new DataTexture(data as Float32Array<ArrayBuffer>, width, data.length / channels / width, format, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}
