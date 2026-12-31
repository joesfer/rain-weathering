import { BufferAttribute, BufferGeometry, DynamicDrawUsage, NormalBlending, Points, ShaderMaterial } from 'three';
import { SurfelFate } from '../../src/flow/flowGraph.ts';
import type { FigureScene } from './scene.ts';
import { pixelsPerUnit } from './stage.ts';

/** Where water goes from each surfel, in the flow graph's layout. */
export interface Paths {
  readonly fate: Uint8Array;
  readonly offsets: Uint32Array;
  readonly targets: Uint32Array;
  readonly fractions: ArrayLike<number>;
}

export interface DropOptions {
  readonly count: number;
  /** In model units: a drop's width, and how far it runs in a second. */
  readonly size: number;
  readonly speed: number;
  readonly gravity: number;
}

/**
 * Drops that follow the paths the simulation computed. They only show those
 * paths: the simulation has no moving water, and the speed here is chosen to
 * be easy to follow. Drops start where rain lands, more of them where more
 * lands. Where a surfel shares its water, each drop picks one of the ways at
 * random by its share, so many drops together spread as the shares say.
 */

/** Points in a drop's tail, and the seconds between them. */
const TAIL = 12;
const TAIL_STEP = 0.03;

export class Drops {
  readonly points: Points;
  private readonly count: number;
  private readonly at: Uint32Array;
  private readonly next: Int32Array;
  private readonly along: Float32Array;
  private readonly fallSpeed: Float32Array;
  private readonly wait: Float32Array;
  private readonly tail: Float32Array;
  private readonly attribute: BufferAttribute;
  private readonly rainUpTo: Float64Array;
  private sinceTailStep = 0;
  private paths: Paths | undefined;

  constructor(private readonly scene: Pick<FigureScene, 'positions' | 'normals' | 'areas' | 'landedRain' | 'spacing'>, private readonly options: DropOptions) {
    const drops = (this.count = options.count);
    this.at = new Uint32Array(drops);
    this.next = new Int32Array(drops);
    this.along = new Float32Array(drops);
    this.fallSpeed = new Float32Array(drops);
    this.wait = new Float32Array(drops);
    this.tail = new Float32Array(drops * TAIL * 3);
    this.attribute = new BufferAttribute(this.tail, 3).setUsage(DynamicDrawUsage);
    const count = scene.areas.length;
    this.rainUpTo = new Float64Array(count);
    let sum = 0;
    for (let i = 0; i < count; i++) this.rainUpTo[i] = sum += scene.landedRain[i] * scene.areas[i];

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.attribute);
    geometry.setAttribute('age', new BufferAttribute(Float32Array.from({ length: this.count * TAIL }, (_, i) => (i % TAIL) / (TAIL - 1)), 1));
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending,
      uniforms: { pixelsPerUnit, size: { value: options.size } },
      vertexShader: `
        attribute float age;
        uniform float pixelsPerUnit, size;
        varying float fade;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = max(1.5, size * mix(1.0, 0.46, age) * pixelsPerUnit / gl_Position.w);
          fade = 1.0 - age;
        }`,
      fragmentShader: `
        varying float fade;
        void main() {
          float r = 2.0 * length(gl_PointCoord - 0.5);
          if (r > 1.0) discard;
          vec3 colour = mix(vec3(0.12, 0.42, 0.85), vec3(0.62, 0.85, 1.0), fade * fade);
          gl_FragColor = vec4(colour, (0.12 + 0.88 * fade * fade) * smoothstep(1.0, 0.6, r));
        }`,
    });
    this.points = new Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 1;
    // Spread the first drops over a few seconds, or they would move as a wave.
    for (let d = 0; d < this.count; d++) this.land(d, 5 * Math.random());
  }

  /** Follow these paths from now on. Drops on their way carry on from where they are. */
  follow(paths: Paths): void {
    this.paths = paths;
  }

  step(seconds: number): void {
    if (!this.paths) return;
    this.sinceTailStep += seconds;
    const shift = this.sinceTailStep >= TAIL_STEP;
    if (shift) this.sinceTailStep = 0;
    for (let d = 0; d < this.count; d++) {
      if (shift) this.tail.copyWithin(3 * TAIL * d + 3, 3 * TAIL * d, 3 * TAIL * (d + 1) - 3);
      this.move(d, seconds);
    }
    this.attribute.needsUpdate = true;
  }

  private move(d: number, seconds: number): void {
    if (this.wait[d] > 0) {
      this.wait[d] -= seconds;
      if (this.wait[d] <= 0) this.choose(d);
      return;
    }
    const { positions: p, normals: n, spacing } = this.scene;
    const head = 3 * TAIL * d;
    if (this.fallSpeed[d] > 0) {
      // Falling onto another surfel, or off the teapot onto the ground.
      this.fallSpeed[d] += this.options.gravity * seconds;
      this.tail[head + 1] -= this.fallSpeed[d] * seconds;
      const j = this.next[d];
      if (this.tail[head + 1] > (j < 0 ? 0 : p[3 * j + 1])) return;
      if (j < 0) return this.land(d, 0.3 * Math.random());
      this.at[d] = j;
      this.fallSpeed[d] = 0;
      return this.choose(d);
    }
    let travel = this.options.speed * seconds;
    while (travel > 0) {
      const i = this.at[d], j = this.next[d];
      const length = Math.max(1e-6, Math.hypot(p[3 * j] - p[3 * i], p[3 * j + 1] - p[3 * i + 1], p[3 * j + 2] - p[3 * i + 2]));
      const left = (1 - this.along[d]) * length;
      if (travel < left) {
        this.along[d] += travel / length;
        break;
      }
      travel -= left;
      this.at[d] = j;
      this.choose(d);
      if (this.fallSpeed[d] > 0 || this.wait[d] > 0) return;
    }
    const i = this.at[d], j = this.next[d], t = this.along[d];
    for (let c = 0; c < 3; c++) {
      this.tail[head + c] = (1 - t) * (p[3 * i + c] + 0.4 * spacing * n[3 * i + c]) + t * (p[3 * j + c] + 0.4 * spacing * n[3 * j + c]);
    }
  }

  /** Picks where the drop goes from the surfel it has reached. */
  private choose(d: number): void {
    const { fate, offsets, targets, fractions } = this.paths!;
    const i = this.at[d];
    this.along[d] = 0;
    if (fate[i] === SurfelFate.pool) return this.land(d, 0);
    if (fate[i] === SurfelFate.dripOffMesh) {
      this.next[d] = -1;
      this.fallSpeed[d] = 1e-3;
      return;
    }
    let share = Math.random(), k = offsets[i];
    while (k < offsets[i + 1] - 1 && (share -= fractions[k]) > 0) k++;
    this.next[d] = targets[k];
    if (fate[i] === SurfelFate.drip) this.fallSpeed[d] = 1e-3;
  }

  /** Starts the drop again at a surfel picked by the rain landing there. */
  private land(d: number, wait: number): void {
    const { positions: p } = this.scene;
    const target = Math.random() * this.rainUpTo[this.rainUpTo.length - 1];
    let low = 0, high = this.rainUpTo.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.rainUpTo[middle] < target) low = middle + 1;
      else high = middle;
    }
    this.at[d] = low;
    this.fallSpeed[d] = 0;
    this.wait[d] = Math.max(wait, 1e-3);
    // Hidden inside the surface until it starts, so no tail stretches across.
    for (let k = 0; k < TAIL; k++) for (let c = 0; c < 3; c++) this.tail[3 * (TAIL * d + k) + c] = p[3 * low + c] - this.scene.spacing * this.scene.normals[3 * low + c];
  }
}
