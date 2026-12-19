/**
 * The page: loads a cache and shows any per-surfel quantity as a continuous
 * field over the mesh, drawn with WebGPU.
 *
 * URL parameters: `cache` (a folder under /cache), `attribute` (the quantity
 * shown), `radius` (the kernel radius in spacings) and `view` (`front`,
 * `side` or `threeQuarter`).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { surfelQuantityNames as q } from '../cache/format.ts';
import { openCache } from '../cache/readCache.ts';
import { loadFlowView } from '../flow/flowView.ts';
import type { RoutingMode } from '../flow/flowGraph.ts';
import { isFixedView, placeCamera } from './cameraViews.ts';
import { describeMapping, valueComponents } from './colourMapping.ts';
import { createControls } from './controls.ts';
import { DEFAULT_KERNEL_RADIUS_IN_SPACINGS } from './fieldKernel.ts';
import { FieldPass } from './fieldPass.ts';
import { FrameUniforms } from './frameUniforms.ts';
import { GBuffer, GBufferPass, uploadMesh } from './gbufferPass.ts';
import { createGpuContext, ViewerError } from './gpuContext.ts';
import { buildLookupGrid, reorderValues, type LookupGrid } from './lookupGrid.ts';
import { encodeFrameCopy, savePng } from './pngExport.ts';
import { loadSurfels } from './surfelAttributes.ts';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const message = document.getElementById('message') as HTMLElement;

function showMessage(text: string): void {
  message.textContent = text;
  message.hidden = false;
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response.arrayBuffer();
}

async function main(): Promise<void> {
  const gpu = await createGpuContext(canvas, showMessage);
  const { device } = gpu;

  const available = JSON.parse(new TextDecoder().decode(await fetchBytes('cache/index.json'))) as string[];
  if (available.length === 0) throw new ViewerError('No caches found; run `npm run precompute` first.');
  const cacheName = params.get('cache') ?? available[0];
  const cache = await openCache((file) => fetchBytes(`cache/${cacheName}/${file}`));
  const spacing = cache.manifest.spacing;
  const surfels = await loadSurfels(cache);
  const flow = await loadFlowView(cache);
  const attributes = new Map([...surfels.attributes, ...(flow?.attributes ?? [])]);

  const meshPositions = await cache.load(q.meshPositions, 'float32');
  const meshNormals = await cache.load(q.meshNormals, 'float32');
  const meshIndices = await cache.load(q.meshIndices, 'uint32');
  const mesh = uploadMesh(device, meshPositions, meshNormals, meshIndices);

  const state = {
    quantity: attributes.has(params.get('attribute') ?? '') ? params.get('attribute')! : 'normal',
    radiusInSpacings: Number(params.get('radius')) || DEFAULT_KERNEL_RADIUS_IN_SPACINGS,
  };

  const frame = new FrameUniforms(device);
  const gbuffer = new GBuffer(device);
  const gbufferPass = new GBufferPass(device, frame, mesh);
  const fieldPass = new FieldPass(device, gpu.format, frame);

  let grid: LookupGrid;
  const setRadius = (inSpacings: number) => {
    grid = buildLookupGrid(surfels.positions, surfels.normals, inSpacings * spacing);
    fieldPass.setGrid(grid);
    state.radiusInSpacings = inSpacings;
  };
  const uploadValues = () => {
    const { values, mapping } = attributes.get(state.quantity)!.values();
    const components = valueComponents(mapping);
    fieldPass.setValues(reorderValues(grid, values, components), components, mapping);
  };
  setRadius(state.radiusInSpacings);
  uploadValues();

  // Camera and redraw on demand: only when the camera moves or a value changes.
  const camera = new THREE.PerspectiveCamera(40, 1, 0.001, 1000);
  const orbit = new OrbitControls(camera, canvas);
  const bounds = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(meshPositions, 3));
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());

  let redrawPending = false;
  let cameraMoved = true;
  let lastRedrawMs = 0;
  let saveRequested = false;
  const requestRedraw = (moved: boolean) => {
    cameraMoved ||= moved;
    if (redrawPending) return;
    redrawPending = true;
    requestAnimationFrame(redraw);
  };
  const resize = () => {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (gbuffer.resize(width, height)) cameraMoved = true;
  };
  function redraw(): void {
    redrawPending = false;
    resize();
    const start = performance.now();
    const encoder = device.createCommandEncoder();
    if (cameraMoved) {
      frame.update(camera, canvas.width, canvas.height, window.devicePixelRatio || 1);
      gbufferPass.encode(encoder, gbuffer);
      cameraMoved = false;
    }
    const target = gpu.context.getCurrentTexture();
    fieldPass.encode(encoder, gbuffer, target.createView());
    const copy = saveRequested ? encodeFrameCopy(device, encoder, target) : undefined;
    saveRequested = false;
    device.queue.submit([encoder.finish()]);
    if (copy) void savePng(copy, caption(), `patina-${cacheName}-${state.quantity}.png`);
    device.queue.onSubmittedWorkDone().then(() => {
      lastRedrawMs = performance.now() - start;
      describe();
    });
  }

  resize();
  placeCamera(camera, orbit, sphere, isFixedView(params.get('view')) ? params.get('view') as 'front' : 'threeQuarter');
  orbit.addEventListener('change', () => requestRedraw(true));
  window.addEventListener('resize', () => requestRedraw(true));

  const caption = () => {
    const { mapping } = attributes.get(state.quantity)!.values();
    const lines = [
      `${attributes.get(state.quantity)!.label} (${describeMapping(mapping)})`,
      `${cacheName}: ${surfels.count.toLocaleString()} surfels, spacing ${spacing}; `
        + `kernel radius ${state.radiusInSpacings} spacings (${(state.radiusInSpacings * spacing).toPrecision(3)})`,
    ];
    if (flow) lines.push(`flow: ${flow.settings.routing} routing, drips below ${flow.settings.dripThresholdDegrees}°; ${flow.summary()}`);
    return lines;
  };

  const controls = createControls(document.body, {
    quantities: [...attributes].map(([value, a]) => ({ value, label: a.label })),
    quantity: state.quantity,
    caches: available,
    cache: cacheName,
    radiusInSpacings: state.radiusInSpacings,
    flow: flow ? { ...flow.settings } : undefined,
  }, {
    quantity(value) {
      state.quantity = value;
      uploadValues();
      requestRedraw(false);
    },
    radius(inSpacings) {
      const previous = state.radiusInSpacings;
      try {
        setRadius(inSpacings);
      } catch (error) {
        showMessage(error instanceof Error ? error.message : String(error));
        setRadius(previous);
      }
      uploadValues();
      requestRedraw(false);
    },
    routing(mode) {
      flow!.settings.routing = mode as RoutingMode;
      reroute();
    },
    dripThreshold(degrees) {
      flow!.settings.dripThresholdDegrees = degrees;
      reroute();
    },
    view(name) {
      placeCamera(camera, orbit, sphere, name);
      requestRedraw(true);
    },
    cache(name) {
      params.set('cache', name);
      location.search = params.toString();
    },
    savePng() {
      saveRequested = true;
      requestRedraw(false);
    },
  }, spacing);

  const reroute = () => {
    flow!.update();
    if (state.quantity === 'flow' || state.quantity === 'drips') uploadValues();
    requestRedraw(false);
  };
  const describe = () => controls.setStatus([...caption().slice(1), `last redraw ${lastRedrawMs.toFixed(1)} ms at ${canvas.width} × ${canvas.height}`]);

  requestRedraw(true);
}

main().catch((error: unknown) => {
  showMessage(error instanceof Error ? error.message : String(error));
  console.error(error);
});
