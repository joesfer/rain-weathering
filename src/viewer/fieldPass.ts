import { SAME_SIDE_MIN_DOT } from '../surfels/surfels.ts';
import { COLOUR_MAPPING_WGSL } from './colourMappingShader.ts';
import { FRAME_WGSL, type FrameUniforms } from './frameUniforms.ts';
import type { GBuffer } from './gbufferPass.ts';
import type { SurfelBuffers } from './surfelBuffers.ts';

/**
 * The full-screen pass that evaluates the field once per visible pixel.
 *
 * Each pixel reads its depth and normal from the G-buffer, rebuilds its
 * world position, finds its lookup-grid cell, and sums the Wendland-weighted
 * values of the same-side surfels within the kernel radius in that cell and
 * its 26 neighbours (`fieldKernel.ts` is the CPU reference). The result is
 * mapped to colour and shaded with the mesh normal. Where the total weight
 * is zero the pixel shows the hole colour.
 */

/** What the pass shows at each pixel. */
export type FieldDisplay = 'field' | 'holes' | 'plain';

const DISPLAY_CODES: Record<FieldDisplay, number> = { field: 0, holes: 1, plain: 2 };

const SHADER = /* wgsl */ `
${FRAME_WGSL}
${COLOUR_MAPPING_WGSL}

struct Field {
  origin: vec3f,
  // The kernel radius.
  cellSize: f32,
  dims: vec3i,
  // 0 the field, 1 the field greyed with holes highlighted, 2 plain grey.
  display: u32,
  // Values per surfel: 1, or 3 for directions.
  components: u32,
  // Take the nearest surfel's value instead of blending.
  nearest: u32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> field: Field;
@group(0) @binding(2) var<uniform> mapping: Mapping;
@group(0) @binding(3) var depthTexture: texture_depth_2d;
@group(0) @binding(4) var normalTexture: texture_2d<f32>;
@group(0) @binding(5) var<storage, read> cellStart: array<u32>;
@group(0) @binding(6) var<storage, read> surfelPositions: array<vec4f>;
@group(0) @binding(7) var<storage, read> surfelNormals: array<vec4f>;
@group(0) @binding(8) var<storage, read> surfelValues: array<f32>;

@vertex fn vertexMain(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let corner = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
}

fn value(k: u32) -> vec3f {
  if (field.components == 3u) {
    return vec3f(surfelValues[3u * k], surfelValues[3u * k + 1u], surfelValues[3u * k + 2u]);
  }
  return vec3f(surfelValues[k], 0.0, 0.0);
}

struct Sample {
  value: vec3f,
  weight: f32,
}

fn evaluate(x: vec3f, n: vec3f) -> Sample {
  let radius = field.cellSize;
  let cell = vec3i(floor((x - field.origin) / radius));
  // Cells adjacent along x are adjacent in memory: each row of three is one range.
  let x0 = max(cell.x - 1, 0);
  let x1 = min(cell.x + 1, field.dims.x - 1);
  var sum = vec3f(0.0);
  var total = 0.0;
  var nearest = radius * radius;
  if (x0 > x1) { return Sample(sum, total); }
  for (var iz = max(cell.z - 1, 0); iz <= min(cell.z + 1, field.dims.z - 1); iz++) {
    for (var iy = max(cell.y - 1, 0); iy <= min(cell.y + 1, field.dims.y - 1); iy++) {
      let row = field.dims.x * (iy + field.dims.y * iz);
      let end = cellStart[row + x1 + 1];
      for (var k = cellStart[row + x0]; k < end; k++) {
        let d = surfelPositions[k].xyz - x;
        let d2 = dot(d, d);
        if (d2 >= radius * radius || dot(surfelNormals[k].xyz, n) < ${SAME_SIDE_MIN_DOT}) { continue; }
        if (field.nearest != 0u) {
          if (d2 < nearest) { nearest = d2; sum = value(k); total = 1.0; }
          continue;
        }
        let q = sqrt(d2) / radius;
        let a = 1.0 - q;
        let w = a * a * a * a * (4.0 * q + 1.0);
        total += w;
        sum += w * value(k);
      }
    }
  }
  if (field.nearest == 0u && total > 0.0) { sum /= total; }
  return Sample(sum, total);
}

@fragment fn fragmentMain(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(fragment.xy);
  let depth = textureLoad(depthTexture, pixel, 0);
  if (depth == 0.0) { return vec4f(BACKGROUND, 1.0); }
  let n = normalize(textureLoad(normalTexture, pixel, 0).xyz * 2.0 - 1.0);
  let light = shading(frame, n);
  if (field.display == 2u) { return vec4f(SURFACE_GREY * light, 1.0); }

  let ndc = vec2f(fragment.x / frame.viewport.x * 2.0 - 1.0, 1.0 - fragment.y / frame.viewport.y * 2.0);
  let h = frame.inverseViewProjection * vec4f(ndc, depth, 1.0);
  let result = evaluate(h.xyz / h.w, n);

  if (result.weight <= 0.0) { return vec4f(HOLE_COLOUR * (0.6 + 0.4 * light), 1.0); }
  var colour = mapColour(mapping, result.value);
  if (field.display == 1u) { colour = vec3f(0.3 + 0.25 * dot(colour, vec3f(0.299, 0.587, 0.114))); }
  return vec4f(colour * light, 1.0);
}
`;

const FIELD_BYTES = 48;

export class FieldPass {
  display: FieldDisplay = 'field';
  private readonly pipeline: GPURenderPipeline;
  private readonly fieldBuffer: GPUBuffer;
  private readonly fieldData = new ArrayBuffer(FIELD_BYTES);
  private bindGroup?: GPUBindGroup;
  private boundTo?: { depth: GPUTexture; version: number };

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly frame: FrameUniforms,
    private readonly surfels: SurfelBuffers,
  ) {
    const module = device.createShaderModule({ label: 'field', code: SHADER });
    this.pipeline = device.createRenderPipeline({
      label: 'field',
      layout: 'auto',
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    this.fieldBuffer = device.createBuffer({ label: 'field uniforms', size: FIELD_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  encode(encoder: GPUCommandEncoder, gbuffer: GBuffer, target: GPUTextureView): void {
    const { surfels } = this;
    const { grid } = surfels;
    const f = new Float32Array(this.fieldData);
    const i = new Int32Array(this.fieldData);
    const u = new Uint32Array(this.fieldData);
    f.set([...grid.origin, grid.cellSize], 0);
    i.set(grid.dims, 4);
    u[7] = DISPLAY_CODES[this.display];
    u[8] = surfels.components;
    u[9] = surfels.categorical ? 1 : 0;
    this.device.queue.writeBuffer(this.fieldBuffer, 0, this.fieldData);

    if (!this.bindGroup || this.boundTo?.depth !== gbuffer.depth || this.boundTo.version !== surfels.version) {
      this.bindGroup = this.device.createBindGroup({
        label: 'field',
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.frame.buffer } },
          { binding: 1, resource: { buffer: this.fieldBuffer } },
          { binding: 2, resource: { buffer: surfels.mapping } },
          { binding: 3, resource: gbuffer.depth.createView() },
          { binding: 4, resource: gbuffer.normal.createView() },
          { binding: 5, resource: { buffer: surfels.cellStart } },
          { binding: 6, resource: { buffer: surfels.positions } },
          { binding: 7, resource: { buffer: surfels.normals } },
          { binding: 8, resource: { buffer: surfels.values } },
        ],
      });
      this.boundTo = { depth: gbuffer.depth, version: surfels.version };
    }
    const pass = encoder.beginRenderPass({
      label: 'field',
      colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(3);
    pass.end();
  }
}
