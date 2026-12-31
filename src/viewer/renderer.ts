import type * as THREE from 'three';
import { FlowLines, VertexTransferView } from './debugViews.ts';
import { FieldPass } from './fieldPass.ts';
import { FrameUniforms } from './frameUniforms.ts';
import { GBuffer, GBufferPass, type MeshBuffers } from './gbufferPass.ts';
import type { GpuContext } from './gpuContext.ts';
import { SkyPass, type Sky } from './skyPass.ts';
import { StonePass, type StoneSurface } from './stonePass.ts';
import { SurfelBuffers } from './surfelBuffers.ts';
import { SurfelDiscs } from './surfelDiscs.ts';

export type DisplayMode = 'field' | 'surfels' | 'debug';
export type DebugView = 'points' | 'vertexTransfer' | 'flowLines' | 'holes';

export interface DisplayChoice {
  readonly mode: DisplayMode;
  readonly debugView: DebugView;
}

export interface RendererInputs {
  readonly mesh: MeshBuffers;
  readonly vertexPositions: Float32Array;
  readonly vertexNormals: Float32Array;
  readonly surfelPositions: Float32Array;
  readonly surfelNormals: Float32Array;
  readonly surfelAreas: Float32Array;
  readonly spacing: number;
  readonly hasFlow: boolean;
}

/**
 * Composes each display mode from the passes:
 *
 * - Field: G-buffer, then the field over every pixel.
 * - Field, while a forest stone is shown: the stone pass alone.
 * - Surfels: G-buffer, the mesh in plain grey, then the surfel discs.
 * - Debug points: as Surfels, with fixed-size dots.
 * - Debug vertex transfer: the mesh with CPU-evaluated vertex colours.
 * - Debug flow lines: G-buffer, plain grey mesh, then the flow graph's edges.
 * - Debug holes: as Field, greyed, with holes highlighted.
 *
 * A sky, if one is chosen, then fills the pixels left empty in any of them.
 */
export class Renderer {
  readonly frame: FrameUniforms;
  readonly surfels: SurfelBuffers;
  readonly vertexTransfer: VertexTransferView;
  readonly flowLines?: FlowLines;
  private readonly gbuffer: GBuffer;
  private readonly gbufferPass: GBufferPass;
  private readonly fieldPass: FieldPass;
  private readonly discs: SurfelDiscs;
  private readonly stonePass: StonePass;
  private readonly skyPass: SkyPass;
  /** What to draw behind the model. */
  sky: Sky = 'none';
  /** The forest stone to draw in Field mode instead of a quantity. */
  stone?: StoneSurface;
  private gbufferStale = true;

  constructor(gpu: GpuContext, inputs: RendererInputs) {
    const { device, format } = gpu;
    this.frame = new FrameUniforms(device);
    this.gbuffer = new GBuffer(device);
    this.surfels = new SurfelBuffers(device, inputs.surfelAreas);
    this.gbufferPass = new GBufferPass(device, this.frame, inputs.mesh);
    this.fieldPass = new FieldPass(device, format, this.frame, this.surfels);
    this.discs = new SurfelDiscs(device, format, this.frame, this.surfels, inputs.spacing);
    this.vertexTransfer = new VertexTransferView(device, format, this.frame, inputs.mesh, inputs.vertexPositions, inputs.vertexNormals);
    this.stonePass = new StonePass(device, format, this.frame, this.surfels, inputs.mesh, inputs.vertexPositions, inputs.vertexNormals);
    this.skyPass = new SkyPass(device, format, this.frame);
    if (inputs.hasFlow) {
      this.flowLines = new FlowLines(device, format, this.frame, inputs.surfelPositions, inputs.surfelNormals, inputs.spacing);
    }
  }

  /** Reallocates the G-buffer for a new canvas size; returns whether it changed. */
  resize(width: number, height: number): boolean {
    return this.gbuffer.resize(width, height);
  }

  /**
   * Encodes one frame into `target`. The G-buffer pass runs only when the
   * camera moved, or when the last frame drew over its depth.
   */
  encode(encoder: GPUCommandEncoder, target: GPUTexture, camera: THREE.PerspectiveCamera, pixelRatio: number, cameraMoved: boolean, display: DisplayChoice): void {
    const view = target.createView();
    if (cameraMoved) this.frame.update(camera, target.width, target.height, pixelRatio);
    this.encodeModel(encoder, view, cameraMoved, display);
    if (this.sky !== 'none') this.skyPass.encode(encoder, this.gbuffer, view, this.sky);
  }

  private encodeModel(encoder: GPUCommandEncoder, view: GPUTextureView, cameraMoved: boolean, { mode, debugView }: DisplayChoice): void {
    const overlays = mode === 'surfels' || (mode === 'debug' && (debugView === 'points' || debugView === 'flowLines'));

    if (mode === 'debug' && debugView === 'vertexTransfer') {
      this.vertexTransfer.encode(encoder, this.gbuffer, view);
      this.gbufferStale = true;
      return;
    }
    if (mode === 'field' && this.stone) {
      this.stonePass.show(this.stone);
      this.stonePass.encode(encoder, this.gbuffer, view);
      this.gbufferStale = true;
      return;
    }
    if (cameraMoved || this.gbufferStale) this.gbufferPass.encode(encoder, this.gbuffer);
    // Surfels write their depth into the G-buffer's, so the next frame redraws it.
    this.gbufferStale = mode === 'surfels' || (mode === 'debug' && debugView === 'points');
    this.fieldPass.display = overlays ? 'plain' : mode === 'debug' ? 'holes' : 'field';
    this.fieldPass.encode(encoder, this.gbuffer, view);
    if (mode === 'surfels' || (mode === 'debug' && debugView === 'points')) {
      this.discs.shape = mode === 'surfels' ? 'discs' : 'points';
      this.discs.encode(encoder, this.gbuffer, view);
    }
    if (mode === 'debug' && debugView === 'flowLines') this.flowLines?.encode(encoder, this.gbuffer, view);
  }
}
