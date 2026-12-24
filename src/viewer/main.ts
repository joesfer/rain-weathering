/**
 * The page: loads a cache and shows any per-surfel quantity over the mesh
 * with WebGPU, as a continuous field, as the surfels themselves, or in one
 * of the debug views.
 *
 * URL parameters: `cache` (a folder under /cache), `attribute` (the quantity
 * shown), `mode` (`field`, `surfels` or `debug`), `debug` (`points`,
 * `vertexTransfer`, `flowLines` or `holes`), `radius` (the kernel radius in
 * spacings), `view` (`front`, `side` or `threeQuarter`) and `routing`
 * (`downhill`, `adaptive`, `multiple` or `single`). `patina` and `stone` are
 * described where they are read below.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { surfelQuantityNames as q } from '../cache/format.ts';
import { openCache } from '../cache/readCache.ts';
import type { RoutingMode } from '../flow/flowGraph.ts';
import { loadFlowView } from '../flow/flowView.ts';
import { defaultCorrosionRates } from '../patina/corrosion.ts';
import { loadPatinaView } from '../patina/patinaView.ts';
import { loadStoneView } from '../stone/stoneView.ts';
import { shades, type ShadeName } from '../stone/site.ts';
import { isFixedView, placeCamera } from './cameraViews.ts';
import { describeMapping, valueComponents, type MappedValues } from './colourMapping.ts';
import { createControls } from './controls.ts';
import { DEFAULT_KERNEL_RADIUS_IN_SPACINGS } from './fieldKernel.ts';
import { uploadMesh } from './gbufferPass.ts';
import { createGpuContext, ViewerError } from './gpuContext.ts';
import { buildLookupGrid, reorderValues } from './lookupGrid.ts';
import { encodeFrameCopy, savePng } from './pngExport.ts';
import { Renderer, type DebugView, type DisplayChoice, type DisplayMode } from './renderer.ts';
import { loadSurfels } from './surfelAttributes.ts';

const DISPLAY_MODES: readonly DisplayMode[] = ['field', 'surfels', 'debug'];
const DEBUG_VIEWS: readonly DebugView[] = ['points', 'vertexTransfer', 'flowLines', 'holes'];

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const message = document.getElementById('message') as HTMLElement;

function showMessage(text: string): void {
  message.textContent = text;
  message.hidden = false;
}

function pick<T extends string>(value: string | null, choices: readonly T[], fallback: T): T {
  return choices.includes(value as T) ? value as T : fallback;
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
  const routing = params.get('routing');
  if (flow && (routing === 'downhill' || routing === 'adaptive' || routing === 'multiple' || routing === 'single') && routing !== flow.settings.routing) {
    flow.settings.routing = routing;
    flow.update();
  }
  // `patina=<years>` builds up the patina for that many whole years over the flow
  // graph; `height` (real height in metres), `width` (rivulet width in
  // metres), `wander` (degrees), `shift` (years for the rivulets to shift),
  // `soot` (µm settling per year), `uneven` (0 for even metal) and `seed`
  // override its defaults. Flow lines then show the last year's water, running
  // in separate rivulets.
  const patinaYears = Number(params.get('patina'));
  const numberParam = (name: string) => (params.has(name) && Number.isFinite(Number(params.get(name))) ? Number(params.get(name)) : undefined);
  const patina = flow && patinaYears > 0
    ? await loadPatinaView(cache, flow, Object.fromEntries(Object.entries({
      years: patinaYears, realHeightMetres: numberParam('height'), rivuletWidthMetres: numberParam('width'), wanderDegrees: numberParam('wander'),
      yearsToShift: numberParam('shift'), unevenness: numberParam('uneven'), seed: numberParam('seed'),
      rates: params.has('soot') ? { ...defaultCorrosionRates, soot: numberParam('soot') ?? defaultCorrosionRates.soot } : undefined,
    }).filter(([, v]) => v !== undefined)))
    : null;
  if (patina) console.info('patina options', patina.options);
  // `stone=<years>` grows moss and lichen on a stone in a forest for that many
  // whole years; `shade` (`half`, `damp` or `open`), `height` and `seed` override its
  // defaults.
  const stoneYears = Math.round(Number(params.get('stone')));
  const stone = flow && stoneYears > 0
    ? await loadStoneView(cache, flow, {
      years: stoneYears,
      shade: shades[pick(params.get('shade'), Object.keys(shades) as ShadeName[], 'half')],
      ...(numberParam('height') !== undefined && { realHeightMetres: numberParam('height') }),
      ...(numberParam('seed') !== undefined && { seed: numberParam('seed') }),
    })
    : null;
  if (stone) console.info('forest stone options', stone.options);
  const attributes = new Map([...surfels.attributes, ...(flow?.attributes ?? []), ...(patina?.attributes ?? []), ...(stone?.attributes ?? [])]);

  const vertexPositions = await cache.load(q.meshPositions, 'float32');
  const vertexNormals = await cache.load(q.meshNormals, 'float32');
  const mesh = uploadMesh(device, vertexPositions, vertexNormals, await cache.load(q.meshIndices, 'uint32'));
  const renderer = new Renderer(gpu, {
    mesh,
    vertexPositions,
    vertexNormals,
    surfelPositions: surfels.positions,
    surfelNormals: surfels.normals,
    surfelAreas: surfels.areas,
    spacing,
    hasFlow: flow !== null,
  });

  const state = {
    quantity: attributes.has(params.get('attribute') ?? '') ? params.get('attribute')! : stone ? 'stone' : patina ? 'patinaColour' : 'normal',
    radiusInSpacings: Number(params.get('radius')) || DEFAULT_KERNEL_RADIUS_IN_SPACINGS,
    display: {
      mode: pick(params.get('mode'), DISPLAY_MODES, 'field'),
      debugView: pick(params.get('debug'), DEBUG_VIEWS, 'points'),
    } as DisplayChoice,
  };

  // The CPU-side debug views are rebuilt lazily, only while shown.
  let vertexTransferStale = true;
  let flowLinesStale = true;
  const showing = (view: DebugView) => state.display.mode === 'debug' && state.display.debugView === view;

  const setRadius = (inSpacings: number) => {
    renderer.surfels.setGrid(buildLookupGrid(surfels.positions, surfels.normals, inSpacings * spacing));
    state.radiusInSpacings = inSpacings;
  };
  // The shown quantity's values, kept because some take tens of milliseconds
  // to compute and every redraw needs their mapping for the caption.
  let shown: MappedValues;
  const uploadValues = () => {
    shown = attributes.get(state.quantity)!.values();
    renderer.surfels.setValues(shown.values, valueComponents(shown.mapping), shown.mapping);
    renderer.stone = state.quantity === 'stone' ? stone?.surface() : undefined;
    vertexTransferStale = true;
  };
  const refreshDebugViews = () => {
    if (showing('vertexTransfer') && vertexTransferStale) {
      const components = valueComponents(shown.mapping);
      const grid = renderer.surfels.grid;
      renderer.vertexTransfer.update(grid, reorderValues(grid, shown.values, components), shown, components);
      vertexTransferStale = false;
    }
    if (showing('flowLines') && flowLinesStale && flow && renderer.flowLines) {
      const { graph, routed } = patina ? patina.current() : flow.current();
      renderer.flowLines.update(graph, routed);
      flowLinesStale = false;
    }
  };
  setRadius(state.radiusInSpacings);
  uploadValues();

  // Redraw on demand: only when the camera moves, the window resizes, or a
  // value or parameter changes.
  const camera = new THREE.PerspectiveCamera(40, 1, 0.001, 1000);
  const orbit = new OrbitControls(camera, canvas);
  const sphere = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(vertexPositions, 3)).getBoundingSphere(new THREE.Sphere());

  let redrawPending = false;
  let cameraMoved = true;
  let saveRequested = false;
  let lastRedrawMs = 0;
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
    if (renderer.resize(width, height)) cameraMoved = true;
  };
  function redraw(): void {
    redrawPending = false;
    resize();
    refreshDebugViews();
    const start = performance.now();
    const encoder = device.createCommandEncoder();
    const target = gpu.context.getCurrentTexture();
    renderer.encode(encoder, target, camera, window.devicePixelRatio || 1, cameraMoved, state.display);
    cameraMoved = false;
    const copy = saveRequested ? encodeFrameCopy(device, encoder, target) : undefined;
    saveRequested = false;
    device.queue.submit([encoder.finish()]);
    if (copy) void savePng(copy, caption(), `patina-${cacheName}-${state.quantity}-${describeDisplay().replace(/\W+/g, '-')}.png`);
    device.queue.onSubmittedWorkDone().then(() => {
      lastRedrawMs = performance.now() - start;
      describe();
    });
  }

  resize();
  placeCamera(camera, orbit, sphere, isFixedView(params.get('view')) ? params.get('view') as 'front' : 'threeQuarter');
  orbit.addEventListener('change', () => requestRedraw(true));
  window.addEventListener('resize', () => requestRedraw(true));

  const debugLabels: Record<DebugView, string> = {
    points: 'Points',
    vertexTransfer: 'Vertex transfer',
    flowLines: 'Flow lines',
    holes: 'Holes',
  };
  const describeDisplay = () => {
    const { mode, debugView } = state.display;
    return mode === 'debug' ? `debug ${debugLabels[debugView].toLowerCase()}` : mode;
  };
  const caption = () => {
    const title = showing('flowLines')
      ? 'Flow graph edges (opacity by water carried, log scale over four decades; drips in orange)'
      : renderer.stone && state.display.mode === 'field'
        ? attributes.get(state.quantity)!.label
        : `${attributes.get(state.quantity)!.label} (${describeMapping(shown.mapping)}), ${describeDisplay()}`;
    const lines = [
      title,
      `${cacheName}: ${surfels.count.toLocaleString()} surfels, spacing ${spacing}; `
        + `kernel radius ${state.radiusInSpacings} spacings (${(state.radiusInSpacings * spacing).toPrecision(3)})`,
    ];
    if (flow) lines.push(`flow: ${flow.settings.routing} routing, drips below ${flow.settings.dripThresholdDegrees}°; ${flow.summary()}`);
    if (showing('vertexTransfer')) lines.push(`vertex transfer: ${renderer.vertexTransfer.holeVertices.toLocaleString()} vertices with no surfel in reach`);
    return lines;
  };

  const controls = createControls(document.body, {
    modes: DISPLAY_MODES.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
    mode: state.display.mode,
    debugViews: DEBUG_VIEWS.filter((v) => v !== 'flowLines' || flow).map((value) => ({ value, label: debugLabels[value] })),
    debugView: state.display.debugView,
    quantities: [...attributes].map(([value, a]) => ({ value, label: a.label })),
    quantity: state.quantity,
    caches: available,
    cache: cacheName,
    radiusInSpacings: state.radiusInSpacings,
    flow: flow ? { ...flow.settings } : undefined,
  }, {
    mode(value) {
      state.display = { ...state.display, mode: value as DisplayMode };
      requestRedraw(false);
    },
    debugView(value) {
      state.display = { mode: 'debug', debugView: value as DebugView };
      controls.setMode('debug');
      requestRedraw(false);
    },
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
    patina?.update();
    stone?.update();
    flowLinesStale = true;
    if (state.quantity === 'flow' || state.quantity === 'drips' || (patina?.attributes.has(state.quantity) ?? false) || (stone?.attributes.has(state.quantity) ?? false)) uploadValues();
    requestRedraw(false);
  };
  const describe = () => controls.setStatus([...caption().slice(1), `last redraw ${lastRedrawMs.toFixed(1)} ms at ${canvas.width} × ${canvas.height}`]);

  requestRedraw(true);
}

main().catch((error: unknown) => {
  showMessage(error instanceof Error ? error.message : String(error));
  console.error(error);
});
