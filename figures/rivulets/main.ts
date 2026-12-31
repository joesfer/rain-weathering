import { CircleGeometry, Color, Group, Mesh, PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderer } from 'three';
import { Drops } from './drops.ts';
import { YEARS, YEARS_PER_FRAME, YEARS_PER_MOVE, type FromWorker, type Paths, type Water } from './messages.ts';
import { TeapotMesh } from './teapotMesh.ts';

/**
 * The rivulets figure: a bronze teapot in the rain, over a century, with the
 * water in separate rivulets or averaged.
 */

const YEARS_PER_SECOND = 7;
/** Seconds the last year stays before the years start again. */
const HOLD = 4;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('view');
const status = element('status');
const play = element<HTMLButtonElement>('play');
const dropsButton = element<HTMLButtonElement>('drops');
const slider = element<HTMLInputElement>('year');
const yearText = element('yearText');
const waterButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-water]')];

const stillness = matchMedia('(prefers-reduced-motion: reduce)').matches;
let water: Water = new URLSearchParams(location.search).get('water') === 'averaged' ? 'averaged' : 'rivulets';
let year = stillness ? 60 : 0;
let playing = !stillness;
let held = 0;

const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.outputColorSpace = 'srgb-linear';
const scene = new Scene();
scene.background = new Color(0xe9e7e2).convertLinearToSRGB();
const camera = new PerspectiveCamera(24, 1, 0.05, 5);
const turntable = new Group();
turntable.rotation.y = -0.35;
scene.add(turntable);
const shadow = new Mesh(new CircleGeometry(0.2, 48), new ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: 'varying vec2 at; void main() { at = position.xy / 0.2; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying vec2 at; void main() { gl_FragColor = vec4(0.1, 0.09, 0.08, 0.45 * smoothstep(1.0, 0.25, length(at))); }',
}));
shadow.rotation.x = -Math.PI / 2;
shadow.position.y = -0.001;
shadow.visible = false;
scene.add(shadow);

let teapot: TeapotMesh | undefined;
let drops: Drops | undefined;
const paths = new Map<Water, Paths>();

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
  if (data.kind === 'failed') return fail(data.message);
  if (data.kind === 'scene') {
    teapot = new TeapotMesh(data.scene);
    drops = new Drops(data.scene);
    turntable.add(teapot.mesh, drops.points);
    return;
  }
  teapot!.addFrames(data.water, data.frames);
  paths.set(data.water, data.paths);
  update();
};
worker.onerror = (event) => fail(event.message || 'the simulation did not start');
worker.postMessage(new URL('teapot.json', document.baseURI).href);

function fail(message: string): void {
  status.textContent = `This figure could not run: ${message}.`;
  status.hidden = false;
}

/** Brings the controls and the teapot in line with the chosen water and year. */
function update(): void {
  slider.value = String(year);
  yearText.textContent = `Year ${Math.round(year)}`;
  play.textContent = playing ? 'Pause' : 'Play';
  for (const button of waterButtons) button.setAttribute('aria-pressed', String(button.dataset.water === water));
  const ready = teapot?.has(water) ?? false;
  status.hidden = ready;
  if (!ready) return;
  shadow.visible = true;
  teapot!.show(water, year / YEARS_PER_FRAME);
  drops!.follow(paths.get(water)!, Math.floor(Math.max(0, year - 1) / YEARS_PER_MOVE));
}

for (const button of waterButtons) button.addEventListener('click', () => { water = button.dataset.water as Water; update(); draw(); });
dropsButton.addEventListener('click', () => {
  if (!drops) return;
  drops.points.visible = !drops.points.visible;
  dropsButton.setAttribute('aria-pressed', String(drops.points.visible));
  draw();
});
play.addEventListener('click', () => {
  playing = !playing;
  if (playing && year >= YEARS) year = 0;
  held = 0;
  update();
});
slider.addEventListener('input', () => { playing = false; year = Number(slider.value); update(); draw(); });

// Dragging sideways turns the teapot. Up and down still scrolls the page the
// figure sits in, so a phone never gets stuck on it.
let grabbed: number | undefined;
canvas.addEventListener('pointerdown', (event) => { grabbed = event.clientX; canvas.setPointerCapture(event.pointerId); });
canvas.addEventListener('pointermove', (event) => {
  if (grabbed === undefined) return;
  turntable.rotation.y += (event.clientX - grabbed) * (Math.PI / Math.max(320, canvas.clientWidth));
  grabbed = event.clientX;
  draw();
});
for (const name of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(name, () => { grabbed = undefined; });
canvas.addEventListener('keydown', (event) => {
  const turn = { ArrowLeft: -0.1, ArrowRight: 0.1 }[event.key];
  if (turn === undefined) return;
  event.preventDefault();
  turntable.rotation.y += turn;
  draw();
});

function resize(): void {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (width === 0 || height === 0) return;
  const ratio = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  // Far enough to fit the teapot from spout to handle, or its height.
  const distance = Math.max(0.205 / camera.aspect, 0.125) / Math.tan((camera.fov * Math.PI) / 360) + 0.1;
  camera.position.set(0, 0.1 + 0.06 * distance, distance);
  camera.lookAt(0.01, 0.096, 0);
  camera.updateProjectionMatrix();
  drops?.setPixelsPerUnit((height * ratio) / 2);
  draw();
}
new ResizeObserver(resize).observe(canvas);

function draw(): void {
  drops?.setPixelsPerUnit(canvas.height / 2);
  renderer.render(scene, camera);
}

let last: number | undefined;
function tick(now: number): void {
  const seconds = Math.min(0.05, (now - (last ?? now)) / 1000);
  last = now;
  if (teapot?.has(water)) {
    if (playing) {
      if (year < YEARS) year = Math.min(YEARS, year + YEARS_PER_SECOND * seconds);
      else if ((held += seconds) > HOLD) year = held = 0;
      update();
    }
    if (!stillness) drops!.step(seconds);
    if (!stillness || playing) draw();
  }
  request = requestAnimationFrame(tick);
}

// Draw only while the figure is on screen.
let request = 0;
new IntersectionObserver(([entry]) => {
  cancelAnimationFrame(request);
  last = undefined;
  if (entry.isIntersecting) request = requestAnimationFrame(tick);
}).observe(canvas);

update();
