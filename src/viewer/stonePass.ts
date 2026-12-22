import { LOOK_COMPONENTS } from '../stone/forestStone.ts';
import { SAME_SIDE_MIN_DOT } from '../surfels/surfels.ts';
import { COLOUR_MAPPING_WGSL } from './colourMappingShader.ts';
import { BACKGROUND, FRAME_WGSL, type FrameUniforms } from './frameUniforms.ts';
import { DEPTH_FORMAT, drawMesh, MESH_VERTEX_LAYOUT, type GBuffer, type MeshBuffers } from './gbufferPass.ts';
import { createBufferWith } from './gpuContext.ts';
import { reorderValues, type LookupGrid } from './lookupGrid.ts';
import type { SurfelBuffers } from './surfelBuffers.ts';
import { transferToVertices } from './vertexTransfer.ts';

/**
 * Draws a forest stone (`stone/forestStone.ts`): moss that raises the
 * surface, and weathering finer than the surfels.
 *
 * - The mesh is drawn with its vertices pushed out by the moss, so moss
 *   changes the outline and hides what is behind it. Each pixel keeps the
 *   position it had on the bare mesh, and looks the surfels up there: the
 *   G-buffer can't be used, since a position rebuilt from its depth would
 *   lie up to 14 mm off the surfels.
 * - The surfels are about 5 mm apart, so they only say how much of each thing
 *   there is. Noise from 110 mm down to 0.9 mm decides which pixels have it:
 *   a pixel is covered where the noise is below the surfels' level. Noise
 *   finer than a pixel fades out, or it would flicker as the camera moves.
 * - Tufts and pits too fine for the mesh tilt the normal instead, from the
 *   height's slope across the screen (Mikkelsen 2010, "Bump Mapping
 *   Unparametrized Surfaces on the GPU").
 *
 * Depth is drawn first, so the surfels are summed once per visible pixel.
 * Colours and light are set by eye in display values, not in linear light.
 */

/** A forest stone, as this pass needs it. */
export interface StoneSurface {
  /** `LOOK_COMPONENTS` values per surfel; see `stoneLook` for their order. */
  readonly look: Float32Array;
  /** Thickness of the moss on each surfel, in mm. */
  readonly moss: Float32Array;
  readonly unitsPerMetre: number;
}

const SHADER = /* wgsl */ `
${FRAME_WGSL}
${COLOUR_MAPPING_WGSL}

struct Stone {
  origin: vec3f,
  // The kernel radius.
  cellSize: f32,
  dims: vec3i,
  unitsPerMetre: f32,
}

struct Look {
  moss: f32, film: f32, landed: f32, damp: f32,
  orange: f32, hollow: f32, grit: f32, clean: f32,
  lichenAge: f32, pale: f32, warm: f32, light: f32,
  powder: f32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> stone: Stone;
@group(0) @binding(2) var<storage, read> cellStart: array<u32>;
@group(0) @binding(3) var<storage, read> surfelPositions: array<vec4f>;
@group(0) @binding(4) var<storage, read> surfelNormals: array<vec4f>;
@group(0) @binding(5) var<storage, read> surfelLooks: array<mat4x4f>;

// A pseudo-random value for each lattice point (pcg3d; Jarzynski & Olano 2020).
fn hash(cell: vec3i) -> f32 {
  var v = bitcast<vec3u>(cell) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z;
  return f32(v.x >> 8u) / 16777215.0;
}

// Smooth noise from -1 to 1, with bumps about one unit wide.
fn noise(p: vec3f) -> f32 {
  let cell = vec3i(floor(p));
  var t = fract(p);
  t = t * t * (3.0 - 2.0 * t);
  let x00 = mix(hash(cell), hash(cell + vec3i(1, 0, 0)), t.x);
  let x10 = mix(hash(cell + vec3i(0, 1, 0)), hash(cell + vec3i(1, 1, 0)), t.x);
  let x01 = mix(hash(cell + vec3i(0, 0, 1)), hash(cell + vec3i(1, 0, 1)), t.x);
  let x11 = mix(hash(cell + vec3i(0, 1, 1)), hash(cell + vec3i(1, 1, 1)), t.x);
  return 2.0 * mix(mix(x00, x10, t.y), mix(x01, x11, t.y), t.z) - 1.0;
}

// How high the moss stands, in mm, before the tufts: the part the mesh can carry.
fn cushion(moss: f32, clumps: f32) -> f32 {
  return moss * (1.0 + 0.22 * clumps) * smoothstep(0.8, 3.5, moss);
}

struct Varyings {
  @invariant @builtin(position) position: vec4f,
  @location(0) bare: vec3f,
  @location(1) normal: vec3f,
  @location(2) moved: vec3f,
}

@vertex fn vertexMain(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) moss: f32) -> Varyings {
  let raised = cushion(moss, noise(position / stone.unitsPerMetre / 0.012));
  let moved = position + normal * (0.001 * stone.unitsPerMetre * raised);
  return Varyings(frame.viewProjection * vec4f(moved, 1.0), position, normal, moved);
}

struct Sample {
  look: Look,
  weight: f32,
}

// The Field pass's sum over the surfels around x, for all the values at once.
fn evaluate(x: vec3f, n: vec3f) -> Sample {
  let radius = stone.cellSize;
  let cell = vec3i(floor((x - stone.origin) / radius));
  let low = max(cell - 1, vec3i(0));
  let high = min(cell + 1, stone.dims - 1);
  var sum = mat4x4f();
  var total = 0.0;
  for (var iz = low.z; iz <= high.z; iz++) {
    for (var iy = low.y; iy <= high.y; iy++) {
      if (low.x > high.x) { continue; }
      let row = stone.dims.x * (iy + stone.dims.y * iz);
      let end = cellStart[row + high.x + 1];
      for (var k = cellStart[row + low.x]; k < end; k++) {
        let d = surfelPositions[k].xyz - x;
        let d2 = dot(d, d);
        if (d2 >= radius * radius || dot(surfelNormals[k].xyz, n) < ${SAME_SIDE_MIN_DOT}) { continue; }
        let q = sqrt(d2) / radius;
        let a = 1.0 - q;
        let w = a * a * a * a * (4.0 * q + 1.0);
        total += w;
        sum += w * surfelLooks[k];
      }
    }
  }
  sum *= 1.0 / max(total, 1e-20);
  let a = sum[0];
  let b = sum[1];
  let c = sum[2];
  return Sample(Look(a.x, a.y, a.z, a.w, b.x, b.y, b.z, b.w, c.x, c.y, c.z, c.w, sum[3].x), total);
}

@fragment fn fragmentMain(in: Varyings) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let p = in.bare / stone.unitsPerMetre;
  // The width of a pixel on the stone, in metres.
  let pixel = max(length(dpdx(p)), length(dpdy(p)));
  let s = evaluate(in.bare, n);
  let v = s.look;

  let n110 = noise(p / 0.110 + 5.0);
  let n30 = noise(p / 0.030 + 7.0);
  let n12 = noise(p / 0.012) * (1.0 - smoothstep(0.004, 0.012, pixel));
  let n7 = noise(p / 0.0075 + 3.0) * (1.0 - smoothstep(0.0025, 0.0075, pixel));
  let n4 = noise(p / 0.004) * (1.0 - smoothstep(0.0014, 0.004, pixel));
  let n2 = noise(p / 0.0017) * (1.0 - smoothstep(0.0006, 0.0017, pixel));
  let n1 = noise(p / 0.0009) * (1.0 - smoothstep(0.0003, 0.0009, pixel));

  // Shoots, longer up and down than across. This noise is taken on the raised
  // surface: on the bare stone it would stretch down the sides of the moss.
  let m = in.moved / stone.unitsPerMetre;
  let fall = vec3f(1.0, 0.55, 1.0);
  let warp = 0.35 * vec3f(noise(m / 0.006), 0.0, noise(m / 0.006 + 9.0));
  let shoot3 = noise((m * fall) / 0.0034 + warp) * (1.0 - smoothstep(0.0012, 0.0034, pixel));
  let shoot2 = noise((m * fall) / 0.0016 + 2.0 * warp + 4.0) * (1.0 - smoothstep(0.0006, 0.0016, pixel));
  let shoot1 = noise((m * fall) / 0.0009 + 3.0 * warp + 8.0) * (1.0 - smoothstep(0.0003, 0.0009, pixel));
  let covered = smoothstep(1.0, 2.2, v.moss + (1.3 * shoot3 + 1.2 * shoot2 + 0.8 * n7) * smoothstep(0.3, 2.0, v.moss));
  let pit = max(0.0, -(n4 + 0.7 * n2 + 0.3 * n1));

  // Heights in mm: moss with its tufts, or stone with its pits.
  let tufts = 0.5 * n7 + 0.8 * shoot3 + 0.8 * shoot2 + 0.5 * shoot1;
  let rough = 0.30 * n2 + 0.22 * n1;
  let height = cushion(v.moss, n12) + covered * tufts + (1.0 - covered) * (rough - min(v.grit, 2.5) * (0.9 * pit + 0.12 * (1.0 - n12)));
  let across = dpdx(in.bare);
  let down = dpdy(in.bare);
  let r1 = cross(down, n);
  let r2 = cross(n, across);
  let det = dot(across, r1);
  let slope = sign(det) * (dpdx(height) * r1 + dpdy(height) * r2) * 0.001 * stone.unitsPerMetre / max(abs(det), 1e-20);
  // The steepest tufts would turn black, so the tilt stops at 58 degrees.
  let tilt = 0.75 * slope;
  let bumped = normalize(n - tilt * min(1.0, 1.6 / max(length(tilt), 1e-6)));

  // Grey stone made of pale and dark grains 1 to 2 mm wide, purple-brown in
  // broad patches. The grains show through the film.
  // Two noises at an angle to each other, so that their lattices don't show.
  let turned = vec3f(0.36 * p.x + 0.48 * p.y - 0.80 * p.z, 0.60 * p.y - 0.80 * p.x, 0.48 * p.x + 0.64 * p.y + 0.60 * p.z);
  let g13 = noise(turned / 0.0013 + 17.0) * (1.0 - smoothstep(0.0005, 0.0013, pixel));
  let speck = 0.7 * n1 + 0.8 * g13 + 0.3 * n2;
  let grain = 1.0 + 0.26 * smoothstep(0.0, 0.7, speck) - 0.26 * smoothstep(0.0, 0.7, -speck);
  let bare = mix(vec3f(0.62, 0.595, 0.555), vec3f(0.50, 0.455, 0.44), smoothstep(-0.5, 0.6, n110 + 0.5 * n30));
  var colour = bare * grain * (1.0 - 0.20 * min(v.grit, 2.0) * pit);
  // Film of algae and dirt, darker where rain lands.
  let mottle = 0.45 * n110 + 0.6 * n30 + 0.55 * n7 + 0.45 * n4 + 0.35 * n2;
  let rained = smoothstep(0.05, 0.5, v.landed + 0.18 * n30);
  let film = mix(vec3f(0.39, 0.355, 0.28), vec3f(0.275, 0.245, 0.235), rained) * grain;
  colour = mix(colour, film, smoothstep(-0.35, 0.45, mottle + 2.3 * (v.film - 0.36)) * (0.70 + 0.16 * rained));
  // Green algae where it stays wettest.
  colour = mix(colour, vec3f(0.33, 0.35, 0.18) * grain, 0.55 * smoothstep(0.47, 0.72, v.damp + 0.10 * n30 + 0.07 * n7));
  // Orange algae.
  let orange = smoothstep(0.6, 1.35, v.orange + 0.62 * n30 + 0.5 * n7 + 0.45 * n4 + 0.3 * n2) * smoothstep(0.1, 0.4, v.film);
  colour = mix(colour, vec3f(0.50, 0.33, 0.14) * (1.0 + 0.18 * n2 + 0.12 * n1), 0.75 * orange);
  // Dirt in the hollows and the pits.
  let dirt = 0.55 * smoothstep(1.2, 4.5, v.hollow + 0.6 * n12) + 0.45 * smoothstep(0.35, 1.1, pit) * smoothstep(0.15, 0.9, v.grit);
  colour = mix(colour, vec3f(0.15, 0.125, 0.09), min(dirt, 0.8));
  // Clean stone where moss came loose.
  colour = mix(colour, vec3f(0.69, 0.665, 0.61) * grain, 0.8 * v.clean * (1.0 - smoothstep(0.7, 1.2, n4 + n2)));
  // Powdery lichen: no clear edge, and the grains of the stone show through.
  let powder = smoothstep(-0.2, 0.75, 1.75 * v.powder - 1.45 + 0.95 * n110 + 0.6 * n30 + 0.3 * n12 + 0.2 * n4 + 0.12 * n2) * smoothstep(0.02, 0.3, v.powder);
  colour = mix(colour, vec3f(0.618, 0.650, 0.572) * mix(1.0, grain, 0.7), 0.75 * powder * (1.0 - 0.6 * smoothstep(0.35, 1.1, pit)));
  // Lichen: ragged edges, and holes in the crust.
  let crust = smoothstep(0.0, 5.0, v.lichenAge + 3.2 * n4 + 3.0 * n2 + 2.0 * n7) * (1.0 - 0.85 * smoothstep(0.1, 0.6, 0.7 * n4 + 0.8 * n2 + 0.6 * n7));
  let lichen = mix(mix(vec3f(0.58, 0.61, 0.54), vec3f(0.72, 0.73, 0.70), v.pale), vec3f(0.66, 0.61, 0.49), v.warm);
  colour = mix(colour, lichen * (1.0 + 0.10 * n2 + 0.08 * n1 + 0.05 * n4), 0.88 * crust);
  // Moss, brighter where it is thick, with dry brown parts.
  let green = mix(vec3f(0.24, 0.26, 0.10), vec3f(0.41, 0.415, 0.17), clamp(v.moss / 3.2, 0.0, 1.0));
  let dry = 0.55 * smoothstep(0.25, 1.0, n30 + 0.6 * n7 + 0.5 * n4);
  colour = mix(colour, mix(green, vec3f(0.38, 0.30, 0.15), dry) * (1.0 + 0.24 * shoot3 + 0.34 * shoot2 + 0.34 * shoot1), covered);

  // An overcast sky, dimmed by the share of it each point sees, and a weak light that follows the camera.
  let sky = (0.38 + 0.62 * pow(clamp(1.5 * v.light, 0.0, 1.0), 0.7)) * (0.73 + 0.25 * bumped.y);
  let key = 0.30 * max(dot(bumped, frame.lightDirection), 0.0) * smoothstep(0.02, 0.3, v.light);
  if (s.weight <= 0.0) { return vec4f(HOLE_COLOUR, 1.0); }
  return vec4f(clamp(colour * 1.06 * (sky + key), vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

const STONE_BYTES = 32;

export class StonePass {
  private readonly depthPipeline: GPURenderPipeline;
  private readonly colourPipeline: GPURenderPipeline;
  private readonly layout: GPUBindGroupLayout;
  private readonly uniforms: GPUBuffer;
  private look?: GPUBuffer;
  private vertexMoss?: GPUBuffer;
  private bindGroup?: GPUBindGroup;
  private shown?: { surface: StoneSurface; grid: LookupGrid };

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly frame: FrameUniforms,
    private readonly surfels: SurfelBuffers,
    private readonly mesh: MeshBuffers,
    private readonly vertexPositions: Float32Array,
    private readonly vertexNormals: Float32Array,
  ) {
    const module = device.createShaderModule({ label: 'forest stone', code: SHADER });
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const surfelData: GPUBufferBindingLayout = { type: 'read-only-storage' };
    this.layout = device.createBindGroupLayout({
      label: 'forest stone',
      entries: [
        { binding: 0, visibility: both, buffer: {} },
        { binding: 1, visibility: both, buffer: {} },
        ...[2, 3, 4, 5].map((binding) => ({ binding, visibility: GPUShaderStage.FRAGMENT, buffer: surfelData })),
      ],
    });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    const vertex: GPUVertexState = {
      module,
      entryPoint: 'vertexMain',
      buffers: [...MESH_VERTEX_LAYOUT, { arrayStride: 4, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32' }] }],
    };
    const primitive: GPUPrimitiveState = { topology: 'triangle-list', cullMode: 'back' };
    this.depthPipeline = device.createRenderPipeline({
      label: 'forest stone depth', layout, vertex, primitive,
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater' },
    });
    this.colourPipeline = device.createRenderPipeline({
      label: 'forest stone colour', layout, vertex, primitive,
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'equal' },
    });
    this.uniforms = device.createBuffer({ label: 'forest stone uniforms', size: STONE_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  /** Uploads a stone in the surfels' current grid, unless it is there already. */
  show(surface: StoneSurface): void {
    const { grid } = this.surfels;
    if (this.shown?.surface === surface && this.shown.grid === grid) return;
    const uniforms = new ArrayBuffer(STONE_BYTES);
    new Float32Array(uniforms).set([...grid.origin, grid.cellSize]);
    new Int32Array(uniforms).set(grid.dims, 4);
    new Float32Array(uniforms)[7] = surface.unitsPerMetre;
    this.device.queue.writeBuffer(this.uniforms, 0, uniforms);

    const moss = transferToVertices(
      { grid, values: reorderValues(grid, surface.moss, 1), components: 1, nearest: false }, this.vertexPositions, this.vertexNormals,
    );
    this.look?.destroy();
    this.vertexMoss?.destroy();
    this.look = createBufferWith(this.device, 'forest stone look', reorderValues(grid, surface.look, LOOK_COMPONENTS), GPUBufferUsage.STORAGE);
    this.vertexMoss = createBufferWith(this.device, 'moss at vertices', moss.values, GPUBufferUsage.VERTEX);
    this.bindGroup = this.device.createBindGroup({
      label: 'forest stone',
      layout: this.layout,
      entries: [this.frame.buffer, this.uniforms, this.surfels.cellStart, this.surfels.positions, this.surfels.normals, this.look]
        .map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    this.shown = { surface, grid };
  }

  /** Draws the stone over the whole target, and its depth over the G-buffer's. */
  encode(encoder: GPUCommandEncoder, gbuffer: GBuffer, target: GPUTextureView): void {
    if (!this.bindGroup || !this.vertexMoss) return;
    const pass = encoder.beginRenderPass({
      label: 'forest stone depth',
      colorAttachments: [],
      depthStencilAttachment: { view: gbuffer.depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 0 },
    });
    this.draw(pass, this.depthPipeline);
    const colour = encoder.beginRenderPass({
      label: 'forest stone colour',
      colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: [...BACKGROUND, 1] }],
      depthStencilAttachment: { view: gbuffer.depth.createView(), depthLoadOp: 'load', depthStoreOp: 'store' },
    });
    this.draw(colour, this.colourPipeline);
  }

  private draw(pass: GPURenderPassEncoder, pipeline: GPURenderPipeline): void {
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.bindGroup!);
    pass.setVertexBuffer(2, this.vertexMoss!);
    drawMesh(pass, this.mesh);
    pass.end();
  }
}
