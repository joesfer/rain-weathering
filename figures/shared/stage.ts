import { CircleGeometry, Color, Group, Mesh, PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderer, type Object3D } from 'three';

export interface Framing {
  /** Half the width and height that must fit, in model units. */
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** Height the camera looks at, and how far it stands above that, as a share of its distance. */
  readonly lookAt: number;
  readonly rise: number;
  readonly turn?: number;
  /** Radius of the soft shadow on the ground; none if left out. */
  readonly shadow?: number;
}

/**
 * The 3D view every figure shares: a model on a turntable. Dragging sideways
 * turns it. Dragging up and down still scrolls the page the figure sits in,
 * so a phone never gets stuck on it. It draws only while on screen.
 */
export class Stage {
  readonly canvas = document.getElementById('view') as HTMLCanvasElement;
  readonly renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true });
  readonly camera = new PerspectiveCamera(24, 1, 0.02, 20);
  private readonly scene = new Scene();
  private readonly turntable = new Group();
  private readonly shadow: Mesh | undefined;
  private frame = 0;
  private last: number | undefined;

  /** `tick` runs before each frame with the seconds since the last, and returns whether to draw. */
  constructor(private readonly framing: Framing, private readonly tick: (seconds: number) => boolean) {
    this.scene.background = new Color(0xe9e7e2);
    this.turntable.rotation.y = framing.turn ?? 0;
    this.scene.add(this.turntable);
    if (framing.shadow) {
      this.shadow = groundShadow(framing.shadow);
      this.shadow.visible = false;
      this.scene.add(this.shadow);
    }
    this.listen();
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(this.frame);
      this.last = undefined;
      if (entry.isIntersecting) this.frame = requestAnimationFrame(this.step);
    }).observe(this.canvas);
  }

  add(...objects: Object3D[]): void {
    this.turntable.add(...objects);
    if (this.shadow) this.shadow.visible = true;
    this.draw();
  }

  /** Pixels on screen for one model unit, one unit in front of the camera. */
  get pixelsPerUnit(): number {
    return (this.canvas.height / 2) * this.camera.projectionMatrix.elements[5];
  }

  draw(): void {
    pixelsPerUnit.value = this.pixelsPerUnit;
    this.renderer.render(this.scene, this.camera);
  }

  private readonly step = (now: number) => {
    const seconds = Math.min(0.05, (now - (this.last ?? now)) / 1000);
    this.last = now;
    if (this.tick(seconds)) this.draw();
    this.frame = requestAnimationFrame(this.step);
  };

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (width === 0 || height === 0) return;
    const { camera, framing } = this;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const distance = Math.max(framing.halfWidth / camera.aspect, framing.halfHeight) / Math.tan((camera.fov * Math.PI) / 360);
    const back = distance + 0.5 * framing.halfWidth;
    camera.position.set(0, framing.lookAt + framing.rise * back, back);
    camera.lookAt(0, framing.lookAt, 0);
    camera.updateProjectionMatrix();
    this.draw();
  }

  private listen(): void {
    const { canvas, turntable } = this;
    let grabbed: number | undefined;
    canvas.addEventListener('pointerdown', (event) => { grabbed = event.clientX; canvas.setPointerCapture(event.pointerId); });
    canvas.addEventListener('pointermove', (event) => {
      if (grabbed === undefined) return;
      turntable.rotation.y += (event.clientX - grabbed) * (Math.PI / Math.max(320, canvas.clientWidth));
      grabbed = event.clientX;
      this.draw();
    });
    for (const name of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(name, () => { grabbed = undefined; });
    canvas.addEventListener('keydown', (event) => {
      const turn = { ArrowLeft: -0.1, ArrowRight: 0.1 }[event.key];
      if (turn === undefined) return;
      event.preventDefault();
      turntable.rotation.y += turn;
      this.draw();
    });
  }
}

/** Shared by every material that sizes points in model units. */
export const pixelsPerUnit = { value: 1 };

function groundShadow(radius: number): Mesh {
  const shadow = new Mesh(new CircleGeometry(radius, 48), new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { radius: { value: radius } },
    vertexShader: 'uniform float radius; varying vec2 at; void main() { at = position.xy / radius; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 at; void main() { gl_FragColor = vec4(0.1, 0.09, 0.08, 0.45 * smoothstep(1.0, 0.25, length(at))); }',
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.005 * radius;
  return shadow;
}
