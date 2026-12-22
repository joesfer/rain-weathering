import * as THREE from 'three';

/** The colour behind the model, in display values. */
export const BACKGROUND = [0.082, 0.090, 0.102] as const;

/**
 * Per-frame uniforms shared by every pass: the camera's matrices, the light
 * and the viewport.
 *
 * Depth is reversed (near 1, far 0) into a float buffer, which spreads float
 * precision evenly over distance; the Field pass rebuilds world positions
 * from it.
 */
export const FRAME_WGSL = /* wgsl */ `
struct Frame {
  viewProjection: mat4x4f,
  inverseViewProjection: mat4x4f,
  cameraPosition: vec3f,
  pixelRatio: f32,
  // Towards the light, in world space.
  lightDirection: vec3f,
  _pad0: f32,
  viewport: vec2f,
  _pad1: vec2f,
}

const BACKGROUND = vec3f(${BACKGROUND.join(', ')});
const SURFACE_GREY = vec3f(0.42, 0.435, 0.46);

// Lambert plus ambient, about a light that follows the camera.
fn shading(frame: Frame, normal: vec3f) -> f32 {
  return 0.35 + 0.65 * max(dot(normal, frame.lightDirection), 0.0);
}
`;

const FRAME_BYTES = 176;

/** OpenGL clip depth (-1 near, 1 far) to WebGPU reversed depth (1 near, 0 far). */
const REVERSE_DEPTH = new THREE.Matrix4().set(
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, -0.5, 0.5,
  0, 0, 0, 1,
);

/** The light's direction in camera space: from above, left and behind the viewer. */
const LIGHT_IN_CAMERA = new THREE.Vector3(-0.35, 0.6, 1).normalize();

export class FrameUniforms {
  readonly buffer: GPUBuffer;
  private readonly data = new Float32Array(FRAME_BYTES / 4);
  private readonly viewProjection = new THREE.Matrix4();
  private readonly inverse = new THREE.Matrix4();
  private readonly light = new THREE.Vector3();

  constructor(private readonly device: GPUDevice) {
    this.buffer = device.createBuffer({ label: 'frame uniforms', size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  update(camera: THREE.PerspectiveCamera, width: number, height: number, pixelRatio: number): void {
    camera.updateMatrixWorld();
    this.viewProjection.multiplyMatrices(REVERSE_DEPTH, camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    this.inverse.copy(this.viewProjection).invert();
    this.light.copy(LIGHT_IN_CAMERA).transformDirection(camera.matrixWorld);
    const d = this.data;
    d.set(this.viewProjection.elements, 0);
    d.set(this.inverse.elements, 16);
    d.set([camera.position.x, camera.position.y, camera.position.z, pixelRatio], 32);
    d.set([this.light.x, this.light.y, this.light.z, 0], 36);
    d.set([width, height, 0, 0], 40);
    this.device.queue.writeBuffer(this.buffer, 0, d);
  }
}
