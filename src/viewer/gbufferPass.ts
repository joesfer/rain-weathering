import { createBufferWith } from './gpuContext.ts';
import { FRAME_WGSL, type FrameUniforms } from './frameUniforms.ts';

/**
 * Renders the mesh once into a G-buffer: reversed depth, and the
 * interpolated vertex normal. The Field pass rebuilds each pixel's world
 * position from its depth and the inverse view-projection: the depth buffer
 * is needed anyway, and a stored position would add 16 bytes a pixel.
 */

export const DEPTH_FORMAT: GPUTextureFormat = 'depth32float';
/** Normals as 0.5 n + 0.5, ten bits a component: well under a degree of error. */
export const NORMAL_FORMAT: GPUTextureFormat = 'rgb10a2unorm';

/** The mesh's vertex and index buffers, shared by every pass that draws it. */
export interface MeshBuffers {
  readonly positions: GPUBuffer;
  readonly normals: GPUBuffer;
  readonly indices: GPUBuffer;
  readonly indexCount: number;
  readonly vertexCount: number;
}

export function uploadMesh(device: GPUDevice, positions: Float32Array, normals: Float32Array, indices: Uint32Array): MeshBuffers {
  return {
    positions: createBufferWith(device, 'mesh positions', positions, GPUBufferUsage.VERTEX),
    normals: createBufferWith(device, 'mesh normals', normals, GPUBufferUsage.VERTEX),
    indices: createBufferWith(device, 'mesh indices', indices, GPUBufferUsage.INDEX),
    indexCount: indices.length,
    vertexCount: positions.length / 3,
  };
}

export const MESH_VERTEX_LAYOUT: GPUVertexBufferLayout[] = [
  { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
  { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
];

export function drawMesh(pass: GPURenderPassEncoder, mesh: MeshBuffers): void {
  pass.setVertexBuffer(0, mesh.positions);
  pass.setVertexBuffer(1, mesh.normals);
  pass.setIndexBuffer(mesh.indices, 'uint32');
  pass.drawIndexed(mesh.indexCount);
}

export class GBuffer {
  depth!: GPUTexture;
  normal!: GPUTexture;
  width = 0;
  height = 0;

  constructor(private readonly device: GPUDevice) {}

  /** Reallocates the textures if the size changed; returns whether it did. */
  resize(width: number, height: number): boolean {
    if (width === this.width && height === this.height) return false;
    this.depth?.destroy();
    this.normal?.destroy();
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    this.depth = this.device.createTexture({ label: 'G-buffer depth', size: [width, height], format: DEPTH_FORMAT, usage });
    this.normal = this.device.createTexture({ label: 'G-buffer normal', size: [width, height], format: NORMAL_FORMAT, usage });
    this.width = width;
    this.height = height;
    return true;
  }
}

const SHADER = /* wgsl */ `
${FRAME_WGSL}
@group(0) @binding(0) var<uniform> frame: Frame;

struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
}

@vertex fn vertexMain(@location(0) position: vec3f, @location(1) normal: vec3f) -> Varyings {
  return Varyings(frame.viewProjection * vec4f(position, 1.0), normal);
}

@fragment fn fragmentMain(in: Varyings) -> @location(0) vec4f {
  return vec4f(0.5 * normalize(in.normal) + 0.5, 1.0);
}
`;

export class GBufferPass {
  private readonly pipeline: GPURenderPipeline;
  private readonly bindGroup: GPUBindGroup;

  constructor(device: GPUDevice, frame: FrameUniforms, private readonly mesh: MeshBuffers) {
    const module = device.createShaderModule({ label: 'G-buffer', code: SHADER });
    this.pipeline = device.createRenderPipeline({
      label: 'G-buffer',
      layout: 'auto',
      vertex: { module, entryPoint: 'vertexMain', buffers: MESH_VERTEX_LAYOUT },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format: NORMAL_FORMAT }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater' },
    });
    this.bindGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: frame.buffer } }],
    });
  }

  encode(encoder: GPUCommandEncoder, gbuffer: GBuffer): void {
    const pass = encoder.beginRenderPass({
      label: 'G-buffer',
      colorAttachments: [{ view: gbuffer.normal.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0.5, 0.5, 0.5, 0] }],
      depthStencilAttachment: { view: gbuffer.depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 0 },
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    drawMesh(pass, this.mesh);
    pass.end();
  }
}
