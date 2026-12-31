import { FRAME_WGSL, type FrameUniforms } from './frameUniforms.ts';
import { DEPTH_FORMAT, type GBuffer } from './gbufferPass.ts';
import { NOISE_WGSL } from './noiseShader.ts';

/**
 * Fills the pixels the model leaves empty with a sky, for showcase pictures.
 *
 * The sky is a function of the view direction alone, like an environment map
 * at infinity, so it turns with the camera. It is made of noise rather than
 * a photo: nothing to download, and no licence to respect. It is only a
 * backdrop and doesn't light the model, whose colours stay as they are.
 *
 * - `overcast`: grey cloud over a pale, misty horizon, with faint rain.
 * - `forest`: trunks and leaves out of focus in green mist, with faint rain.
 *
 * Colours are set by eye in display values, not in linear light.
 */
export const SKIES = ['none', 'overcast', 'forest'] as const;
export type Sky = (typeof SKIES)[number];

const SHADER = /* wgsl */ `
${FRAME_WGSL}
${NOISE_WGSL}

@group(0) @binding(0) var<uniform> frame: Frame;

// At depth 0, the far plane, where an equal depth means that nothing was drawn.
@vertex fn vertexMain(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let corner = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
}

// The direction seen through a pixel, in world space.
fn viewDirection(fragment: vec2f) -> vec3f {
  let ndc = vec2f(fragment.x / frame.viewport.x * 2.0 - 1.0, 1.0 - fragment.y / frame.viewport.y * 2.0);
  let h = frame.inverseViewProjection * vec4f(ndc, 0.5, 1.0);
  return normalize(h.xyz / h.w - frame.cameraPosition);
}

// Noise summed over five octaves, from about -1 to 1.
fn layered(p: vec3f) -> f32 {
  var sum = 0.0;
  var weight = 0.5;
  var q = p;
  for (var i = 0; i < 5; i++) {
    sum += weight * noise(q);
    // Turned between octaves, so that their lattices don't line up.
    q = 2.03 * vec3f(0.80 * q.x - 0.60 * q.z, q.y, 0.60 * q.x + 0.80 * q.z) + 17.0;
    weight *= 0.5;
  }
  return sum;
}

// Rain far away: thin slanted streaks, 0 to 1.
fn rain(d: vec3f) -> f32 {
  let around = atan2(d.x, -d.z) + 0.10 * d.y;
  let fine = noise(vec3f(around * 420.0, d.y * 24.0, 3.0));
  let coarse = noise(vec3f(around * 170.0, d.y * 15.0, 8.0));
  let gusts = 0.6 + 0.4 * noise(vec3f(d.x * 5.0, d.y * 3.0, d.z * 5.0));
  return gusts * (0.6 * smoothstep(0.35, 0.95, fine) + 0.4 * smoothstep(0.35, 0.95, coarse));
}

// Hides the steps between 8-bit greys in the smooth parts.
fn dither(fragment: vec2f) -> f32 {
  return (hash(vec3i(vec2i(fragment), 0)) - 0.5) / 255.0;
}

@fragment fn overcast(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let d = viewDirection(fragment.xy);
  // Clouds are wider than tall this close to the horizon.
  let p = d * vec3f(3.2, 8.0, 3.2);
  let billow = layered(p + 0.6 * vec3f(layered(p + 5.0), layered(p + 11.0), 0.0));
  let above = smoothstep(-0.10, 0.30, d.y);
  let haze = mix(vec3f(0.665, 0.685, 0.70), vec3f(0.47, 0.50, 0.53), above);
  let cloud = haze + (0.05 + 0.12 * above) * billow;
  let ground = mix(vec3f(0.36, 0.375, 0.385), haze, smoothstep(-0.32, -0.02, d.y + 0.03 * billow));
  let colour = mix(ground, cloud, smoothstep(-0.12, 0.02, d.y)) + 0.045 * rain(d);
  return vec4f(colour + dither(fragment.xy), 1.0);
}

@fragment fn forest(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let d = viewDirection(fragment.xy);
  let around = atan2(d.x, -d.z);
  // Mist, lighter where the canopy opens.
  let glow = 0.5 + 0.5 * noise(d * vec3f(4.0, 3.0, 4.0) + 21.0);
  var colour = mix(vec3f(0.40, 0.47, 0.40), vec3f(0.63, 0.69, 0.61), glow * smoothstep(-0.25, 0.20, d.y));
  // Two rows of trunks, the nearer one darker and wider. Low octaves only: they are out of focus.
  let lean = 0.05 * noise(vec3f(around * 6.0, d.y * 2.0, 1.0));
  let far = smoothstep(0.25, 0.75, noise(vec3f((around + lean) * 34.0, 0.5, 4.0)));
  let near = smoothstep(0.15, 0.55, noise(vec3f((around - lean) * 15.0, 0.5, 9.0)));
  colour = mix(colour, vec3f(0.30, 0.355, 0.30), 0.50 * far);
  colour = mix(colour, vec3f(0.185, 0.215, 0.175), 0.70 * near);
  // Leaves, thick above and below and thin between.
  let leaves = 0.55 * noise(d * 17.0 + 2.0) + 0.55 * noise(d * 41.0 + 6.0);
  let thick = smoothstep(0.02, 0.36, abs(d.y - 0.02));
  colour = mix(colour, mix(vec3f(0.17, 0.235, 0.14), vec3f(0.36, 0.47, 0.27), 0.5 + 0.5 * noise(d * 37.0 + 13.0)), 0.70 * smoothstep(-0.35, 0.55, leaves + 1.1 * thick - 0.75));
  colour = mix(colour, vec3f(0.15, 0.185, 0.125), 0.7 * smoothstep(-0.08, -0.35, d.y));
  colour += 0.03 * rain(d);
  return vec4f(colour + dither(fragment.xy), 1.0);
}
`;

export class SkyPass {
  private readonly pipelines: Record<Exclude<Sky, 'none'>, GPURenderPipeline>;
  private readonly bindGroup: GPUBindGroup;

  constructor(device: GPUDevice, format: GPUTextureFormat, frame: FrameUniforms) {
    const module = device.createShaderModule({ label: 'sky', code: SHADER });
    const bindGroupLayout = device.createBindGroupLayout({
      label: 'sky', entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {} }],
    });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
    const pipeline = (entryPoint: Exclude<Sky, 'none'>) => device.createRenderPipeline({
      label: `sky ${entryPoint}`,
      layout,
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint, targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'equal' },
    });
    this.pipelines = { overcast: pipeline('overcast'), forest: pipeline('forest') };
    this.bindGroup = device.createBindGroup({ label: 'sky', layout: bindGroupLayout, entries: [{ binding: 0, resource: { buffer: frame.buffer } }] });
  }

  /** Draws `sky` behind whatever is in the target; needs that picture's depth in the G-buffer. */
  encode(encoder: GPUCommandEncoder, gbuffer: GBuffer, target: GPUTextureView, sky: Exclude<Sky, 'none'>): void {
    const pass = encoder.beginRenderPass({
      label: 'sky',
      colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: { view: gbuffer.depth.createView(), depthReadOnly: true },
    });
    pass.setPipeline(this.pipelines[sky]);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(3);
    pass.end();
  }
}
