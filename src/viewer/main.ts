/**
 * Minimal surfel page: loads a cache and draws its surfels as points coloured
 * by any per-surfel attribute, over the mesh in grey.
 *
 * URL parameters: `cache` (a folder under /cache), `attribute`.
 */
import GUI from 'lil-gui';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { surfelQuantityNames as q } from '../cache/format.ts';
import { openCache } from '../cache/readCache.ts';
import { loadFlowView } from '../flow/flowView.ts';
import { mapColours } from './colourMapping.ts';
import { loadSurfels } from './surfelAttributes.ts';

const params = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x15171a);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.001, 1000);
const controls = new OrbitControls(camera, renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(1, 2, 1.5);
scene.add(sun);

const status = document.getElementById('status') as HTMLElement;

function render(): void {
  renderer.render(scene, camera);
}
controls.addEventListener('change', render);
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  render();
});

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response.arrayBuffer();
}

async function main(): Promise<void> {
  const available = JSON.parse(new TextDecoder().decode(await fetchBytes('cache/index.json'))) as string[];
  if (available.length === 0) throw new Error('No caches found; run `npm run precompute` first.');
  const cacheName = params.get('cache') ?? available[0];
  const cache = await openCache((file) => fetchBytes(`cache/${cacheName}/${file}`));
  const surfels = await loadSurfels(cache);
  const flow = await loadFlowView(cache);
  const attributes = new Map([...surfels.attributes, ...(flow?.attributes ?? [])]);

  const meshGeometry = new THREE.BufferGeometry();
  meshGeometry.setAttribute('position', new THREE.BufferAttribute(await cache.load(q.meshPositions, 'float32'), 3));
  meshGeometry.setAttribute('normal', new THREE.BufferAttribute(await cache.load(q.meshNormals, 'float32'), 3));
  meshGeometry.setIndex(new THREE.BufferAttribute(await cache.load(q.meshIndices, 'uint32'), 1));
  const mesh = new THREE.Mesh(meshGeometry, new THREE.MeshStandardMaterial({
    color: 0x6b6f75,
    roughness: 0.9,
    // Push the surface back slightly so points on it aren't hidden.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  }));
  scene.add(mesh);

  const pointGeometry = new THREE.BufferGeometry();
  pointGeometry.setAttribute('position', new THREE.BufferAttribute(surfels.positions, 3));
  const pointMaterial = new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true });
  const points = new THREE.Points(pointGeometry, pointMaterial);
  scene.add(points);

  const settings = {
    cache: cacheName,
    attribute: params.get('attribute') ?? 'normal',
    pointSize: 3,
    showMesh: true,
  };
  if (!attributes.has(settings.attribute)) settings.attribute = 'normal';

  const applyAttribute = () => {
    const { values, mapping } = attributes.get(settings.attribute)!.values();
    pointGeometry.setAttribute('color', new THREE.BufferAttribute(mapColours(mapping, values), 3));
    render();
  };
  applyAttribute();

  meshGeometry.computeBoundingSphere();
  const sphere = meshGeometry.boundingSphere!;
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).add(new THREE.Vector3(1, 0.8, 1.4).normalize().multiplyScalar(sphere.radius * 2.6));
  camera.near = sphere.radius / 100;
  camera.far = sphere.radius * 20;
  camera.updateProjectionMatrix();
  controls.update();

  const gui = new GUI({ title: 'Surfels' });
  gui.add(settings, 'cache', available).name('Cache').onChange((name: string) => {
    params.set('cache', name);
    location.search = params.toString();
  });
  const labels = Object.fromEntries([...attributes].map(([key, a]) => [a.label, key]));
  gui.add(settings, 'attribute', labels).name('Colour by').onChange(applyAttribute);
  gui.add(settings, 'pointSize', 1, 12, 1).name('Point size').onChange((size: number) => {
    pointMaterial.size = size;
    render();
  });
  gui.add(settings, 'showMesh').name('Show mesh').onChange((show: boolean) => {
    mesh.visible = show;
    render();
  });
  const describe = () => {
    status.textContent = `${cacheName}: ${surfels.count.toLocaleString()} surfels, spacing ${cache.manifest.spacing}`
      + (flow ? `; ${flow.summary()}` : '');
  };
  if (flow) {
    const reroute = () => {
      flow.update();
      applyAttribute();
      describe();
    };
    const folder = gui.addFolder('Flow');
    folder.add(flow.settings, 'routing', { 'Multiple directions (film)': 'multiple', 'Single direction (threads)': 'single' })
      .name('Routing').onChange(reroute);
    folder.add(flow.settings, 'dripThresholdDegrees', 0, 90, 1).name('Drip below horizontal (°)').onFinishChange(reroute);
  }
  if (window.innerWidth < 700) gui.close();

  describe();
  render();
}

main().catch((error: unknown) => {
  status.textContent = error instanceof Error ? error.message : String(error);
  status.classList.add('error');
});
