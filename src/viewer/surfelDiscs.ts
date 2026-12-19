import { COLOUR_MAPPING_WGSL } from './colourMappingShader.ts';
import { FRAME_WGSL, type FrameUniforms } from './frameUniforms.ts';
import { DEPTH_FORMAT, type GBuffer } from './gbufferPass.ts';
import type { SurfelBuffers } from './surfelBuffers.ts';

/**
 * Draws the surfels themselves over the mesh, coloured by value, as
 * instanced quads cut to a circle in the fragment shader with a hard edge,
 * so the sampling pattern shows.
 *
 * - `discs`: each surfel as a flat disc facing along its normal, with the
 *   surfel's area (radius sqrt(area / π)).
 * - `points`: each surfel as a small dot of fixed size on screen.
 *
 * Both lift the surfel a twentieth of a spacing off the surface along its
 * normal, so it wins the depth test against the mesh it lies on.
 */
export type SurfelShape = 'discs' | 'points';

/** The dot size of the `points` shape, in CSS pixels. */
const POINT_SIZE = 4;

const SHADER = /* wgsl */ `
${FRAME_WGSL}
${COLOUR_MAPPING_WGSL}

struct Discs {
  // 0 discs, 1 points.
  shape: u32,
  components: u32,
  // How far each surfel is lifted off the surface.
  lift: f32,
  pointSize: f32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> discs: Discs;
@group(0) @binding(2) var<uniform> mapping: Mapping;
@group(0) @binding(3) var<storage, read> surfelPositions: array<vec4f>;
@group(0) @binding(4) var<storage, read> surfelNormals: array<vec4f>;
@group(0) @binding(5) var<storage, read> surfelValues: array<f32>;

struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) corner: vec2f,
  @location(1) @interpolate(flat) colour: vec3f,
}

const CORNERS = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));

@vertex fn vertexMain(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Varyings {
  let corner = CORNERS[v];
  let surfel = surfelPositions[i];
  let n = surfelNormals[i].xyz;
  let centre = surfel.xyz + discs.lift * n;
  var position: vec4f;
  if (discs.shape == 0u) {
    let helper = select(vec3f(1, 0, 0), vec3f(0, 1, 0), abs(n.y) < 0.9);
    let t = normalize(cross(n, helper));
    let b = cross(n, t);
    position = frame.viewProjection * vec4f(centre + surfel.w * (corner.x * t + corner.y * b), 1.0);
  } else {
    position = frame.viewProjection * vec4f(centre, 1.0);
    position = vec4f(position.xy + corner * discs.pointSize * frame.pixelRatio / frame.viewport * position.w, position.zw);
  }
  var value = vec3f(surfelValues[i], 0.0, 0.0);
  if (discs.components == 3u) {
    value = vec3f(surfelValues[3u * i], surfelValues[3u * i + 1u], surfelValues[3u * i + 2u]);
  }
  let colour = mapColour(mapping, value) * select(1.0, shading(frame, n), discs.shape == 0u);
  return Varyings(position, corner, colour);
}

@fragment fn fragmentMain(in: Varyings) -> @location(0) vec4f {
  if (dot(in.corner, in.corner) > 1.0) { discard; }
  return vec4f(in.colour, 1.0);
}
`;

const DISCS_BYTES = 16;

export class SurfelDiscs {
  shape: SurfelShape = 'discs';
  private readonly pipeline: GPURenderPipeline;
  private readonly uniforms: GPUBuffer;
  private bindGroup?: GPUBindGroup;
  private boundVersion = -1;

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly frame: FrameUniforms,
    private readonly surfels: SurfelBuffers,
    private readonly spacing: number,
  ) {
    const module = device.createShaderModule({ label: 'surfel discs', code: SHADER });
    this.pipeline = device.createRenderPipeline({
      label: 'surfel discs',
      layout: 'auto',
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater' },
    });
    this.uniforms = device.createBuffer({ label: 'disc uniforms', size: DISCS_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  /** Draws over `target`, depth-tested against (and writing into) the G-buffer's depth. */
  encode(encoder: GPUCommandEncoder, gbuffer: GBuffer, target: GPUTextureView): void {
    const { surfels } = this;
    const data = new ArrayBuffer(DISCS_BYTES);
    new Uint32Array(data).set([this.shape === 'discs' ? 0 : 1, surfels.components]);
    new Float32Array(data).set([0.05 * this.spacing, POINT_SIZE], 2);
    this.device.queue.writeBuffer(this.uniforms, 0, data);
    if (!this.bindGroup || this.boundVersion !== surfels.version) {
      this.bindGroup = this.device.createBindGroup({
        label: 'surfel discs',
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.frame.buffer } },
          { binding: 1, resource: { buffer: this.uniforms } },
          { binding: 2, resource: { buffer: surfels.mapping } },
          { binding: 3, resource: { buffer: surfels.positions } },
          { binding: 4, resource: { buffer: surfels.normals } },
          { binding: 5, resource: { buffer: surfels.values } },
        ],
      });
      this.boundVersion = surfels.version;
    }
    const pass = encoder.beginRenderPass({
      label: 'surfel discs',
      colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: { view: gbuffer.depth.createView(), depthLoadOp: 'load', depthStoreOp: 'store' },
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(6, surfels.count);
    pass.end();
  }
}
