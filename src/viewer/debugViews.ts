import { SurfelFate, type FlowGraph } from '../flow/flowGraph.ts';
import type { RoutedWater } from '../flow/routing.ts';
import { mapColour, type MappedValues } from './colourMapping.ts';
import { FRAME_WGSL, type FrameUniforms } from './frameUniforms.ts';
import { DEPTH_FORMAT, drawMesh, MESH_VERTEX_LAYOUT, type GBuffer, type MeshBuffers } from './gbufferPass.ts';
import { createBufferWith } from './gpuContext.ts';
import type { FieldQuery } from './fieldKernel.ts';
import type { LookupGrid } from './lookupGrid.ts';
import { transferToVertices } from './vertexTransfer.ts';

/**
 * The Debug views that need passes of their own: the field evaluated at the
 * mesh's vertices on the CPU, and the flow graph's edges as lines. (Points
 * are `SurfelDiscs`, holes are the Field pass.)
 */

/** The colour of vertices with no surfel in reach, as the Field pass shows holes. */
const HOLE_COLOUR = [1, 0, 0.85] as const;

function packColour(r: number, g: number, b: number, a: number): number {
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(255 * v)));
  return byte(r) | (byte(g) << 8) | (byte(b) << 16) | (byte(a) << 24);
}

const VERTEX_COLOUR_SHADER = /* wgsl */ `
${FRAME_WGSL}
@group(0) @binding(0) var<uniform> frame: Frame;

struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) colour: vec3f,
}

@vertex fn vertexMain(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) colour: vec4f) -> Varyings {
  return Varyings(frame.viewProjection * vec4f(position, 1.0), normal, colour.rgb);
}

@fragment fn fragmentMain(in: Varyings) -> @location(0) vec4f {
  return vec4f(in.colour * shading(frame, normalize(in.normal)), 1.0);
}
`;

/**
 * The Field kernel evaluated at every mesh vertex on the CPU, coloured there,
 * and drawn as vertex colours: a cross-check on the GPU pass, independent of
 * its WGSL. Away from holes the two should agree wherever the mesh is finer
 * than the surfels.
 */
export class VertexTransferView {
  private readonly pipeline: GPURenderPipeline;
  private readonly bindGroup: GPUBindGroup;
  private colours?: GPUBuffer;
  /** Vertices with no surfel in reach, after the last `update`. */
  holeVertices = 0;

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    frame: FrameUniforms,
    private readonly mesh: MeshBuffers,
    private readonly vertexPositions: Float32Array,
    private readonly vertexNormals: Float32Array,
  ) {
    const module = device.createShaderModule({ label: 'vertex transfer', code: VERTEX_COLOUR_SHADER });
    this.pipeline = device.createRenderPipeline({
      label: 'vertex transfer',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vertexMain',
        buffers: [...MESH_VERTEX_LAYOUT, { arrayStride: 4, attributes: [{ shaderLocation: 2, offset: 0, format: 'unorm8x4' }] }],
      },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater' },
    });
    this.bindGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: frame.buffer } }],
    });
  }

  /** Re-evaluates the field at the vertices for these values and this grid. */
  update(grid: LookupGrid, sortedValues: Float32Array, mapped: MappedValues, components: number): void {
    const query: FieldQuery = { grid, values: sortedValues, components, nearest: mapped.mapping.kind === 'categorical' };
    const field = transferToVertices(query, this.vertexPositions, this.vertexNormals);
    const count = field.weights.length;
    const packed = new Uint32Array(count);
    const colour = new Float32Array(3);
    this.holeVertices = 0;
    for (let v = 0; v < count; v++) {
      if (field.weights[v] > 0) {
        mapColour(mapped.mapping, field.values, v, colour, 0);
        packed[v] = packColour(colour[0], colour[1], colour[2], 1);
      } else {
        packed[v] = packColour(...HOLE_COLOUR, 1);
        this.holeVertices++;
      }
    }
    const buffer = createBufferWith(this.device, 'vertex transfer colours', packed, GPUBufferUsage.VERTEX);
    this.colours?.destroy();
    this.colours = buffer;
  }

  encode(encoder: GPUCommandEncoder, gbuffer: GBuffer, target: GPUTextureView): void {
    if (!this.colours) return;
    const pass = encoder.beginRenderPass({
      label: 'vertex transfer',
      colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [0.082, 0.090, 0.102, 1] }],
      depthStencilAttachment: { view: gbuffer.depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 0 },
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.setVertexBuffer(2, this.colours);
    drawMesh(pass, this.mesh);
    pass.end();
  }
}

const LINE_SHADER = /* wgsl */ `
${FRAME_WGSL}
@group(0) @binding(0) var<uniform> frame: Frame;

struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
}

@vertex fn vertexMain(@location(0) position: vec3f, @location(1) colour: vec4f) -> Varyings {
  return Varyings(frame.viewProjection * vec4f(position, 1.0), colour);
}

@fragment fn fragmentMain(in: Varyings) -> @location(0) vec4f {
  return in.colour;
}
`;

const FLOW_EDGE_COLOUR = [0.75, 0.92, 1.0] as const;
const DRIP_EDGE_COLOUR = [1.0, 0.55, 0.1] as const;
/** Edges carrying this many powers of ten less than the wettest edge fade to the faintest. */
const LINE_DECADES = 4;
const FAINTEST_LINE = 0.08;

/**
 * Every edge of the current flow graph as a segment from a surfel to its
 * downstream neighbour, with opacity on a log scale of the water it
 * carries; drip edges in orange, the rest pale blue. Endpoints are lifted a
 * third of a spacing along each surfel's normal so the surface doesn't hide
 * them.
 */
export class FlowLines {
  private readonly pipeline: GPURenderPipeline;
  private readonly bindGroup: GPUBindGroup;
  private vertices?: GPUBuffer;
  private vertexCount = 0;

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    frame: FrameUniforms,
    private readonly positions: Float32Array,
    private readonly normals: Float32Array,
    private readonly spacing: number,
  ) {
    const module = device.createShaderModule({ label: 'flow lines', code: LINE_SHADER });
    this.pipeline = device.createRenderPipeline({
      label: 'flow lines',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vertexMain',
        buffers: [{
          arrayStride: 16,
          attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'unorm8x4' }],
        }],
      },
      fragment: {
        module,
        entryPoint: 'fragmentMain',
        targets: [{
          format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
          },
        }],
      },
      primitive: { topology: 'line-list' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater' },
    });
    this.bindGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: frame.buffer } }],
    });
  }

  /** Rebuilds the segments from a flow graph and the water routed over it. */
  update(graph: FlowGraph, routed: RoutedWater): void {
    const { fate, offsets, targets, fractions, pond } = graph;
    const count = fate.length;
    // Inside a full pond the water has no direction: its edges are only
    // bookkeeping, so they are drawn faintest.
    const withinPond = (i: number, k: number) => pond[i] >= 0 && pond[targets[k]] === pond[i];
    let wettest = 0;
    for (let i = 0; i < count; i++) {
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        if (!withinPond(i, k)) wettest = Math.max(wettest, routed.accumulated[i] * fractions[k]);
      }
    }
    const top = Math.log10(wettest > 0 ? wettest : 1);
    const edges = offsets[count];
    const data = new ArrayBuffer(2 * 16 * edges);
    const f = new Float32Array(data);
    const u = new Uint32Array(data);
    const lift = this.spacing / 3;
    const { positions: p, normals: n } = this;
    let v = 0;
    const vertex = (surfel: number, colour: number) => {
      for (let a = 0; a < 3; a++) f[4 * v + a] = p[3 * surfel + a] + lift * n[3 * surfel + a];
      u[4 * v + 3] = colour;
      v++;
    };
    for (let i = 0; i < count; i++) {
      const rgb = fate[i] === SurfelFate.drip ? DRIP_EDGE_COLOUR : FLOW_EDGE_COLOUR;
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        const water = withinPond(i, k) ? 0 : routed.accumulated[i] * fractions[k];
        const t = water > 0 ? 1 + (Math.log10(water) - top) / LINE_DECADES : 0;
        const colour = packColour(rgb[0], rgb[1], rgb[2], Math.max(FAINTEST_LINE, Math.min(1, t)));
        vertex(i, colour);
        vertex(targets[k], colour);
      }
    }
    const buffer = createBufferWith(this.device, 'flow lines', new Uint8Array(data), GPUBufferUsage.VERTEX);
    this.vertices?.destroy();
    this.vertices = buffer;
    this.vertexCount = v;
  }

  /** Draws over `target`, depth-tested against the G-buffer's depth. */
  encode(encoder: GPUCommandEncoder, gbuffer: GBuffer, target: GPUTextureView): void {
    if (!this.vertices || this.vertexCount === 0) return;
    const pass = encoder.beginRenderPass({
      label: 'flow lines',
      colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: { view: gbuffer.depth.createView(), depthReadOnly: true },
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.setVertexBuffer(0, this.vertices);
    pass.draw(this.vertexCount);
    pass.end();
  }
}
